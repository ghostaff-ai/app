// An agent on our runner asks a person to take over its headless browser tab (browser-live-view). The database decides
// who is asked and when (open_browser_handoff, 20261220100001_browser_handoffs.sql) and holds the deadlines; this is
// the runner's way in: open one, poll it while the person has the tab, close it. The runner then streams the tab over
// a private Realtime channel with the relay token minted here. Nothing of a motivo, a frame or a keystroke is logged.

import { createHmac } from 'node:crypto';
import { motivoWithoutTags } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Refusal } from './connections';
import type { ChatDeps } from './chat';
import type { JobDeps } from './jobs';
import { log } from './log';
import { workingRun } from './runTools';

export type HandoffStatus = 'waiting' | 'live' | 'done' | 'cancelled' | 'expired';

export interface HandoffOpened {
  id: string;
  openBy: string;
  /** The relay token's end: 10 minutes to open, 30 of control, 1 of margin. */
  tokenUntil: string;
}

export interface HandoffStore {
  /** The new hand-off, or the code of why the database refused it (REFUSALS). */
  open(runId: string, motivo: string, queHacer: string | null): Promise<HandoffOpened | { refused: string }>;
  poll(handoff: string, runId: string, active: boolean): Promise<{ status: HandoffStatus; reason: string | null }>;
  close(handoff: string, runId: string): Promise<void>;
  /** The tick's: closes the hand-offs whose run stopped polling or ended. How many. */
  expire(): Promise<number>;
}

export interface HandoffDeps {
  store: HandoffStore;
  /** Where the runner joins the channel and with what; null while the live view is not configured. */
  relay: { url: string; anonKey: string; jwtSecret: string } | null;
}

/** What the agent is told when the database refuses a request, by the code it answers. */
export const REFUSALS: Record<string, string> = {
  quiet_hours: 'fuera de horario',
  nobody: 'no hay nadie a quien pedírselo',
  no_time: 'no queda tiempo en esta ejecución',
  too_many: 'ya has pedido ayuda 6 veces en esta ejecución',
  one_open: 'ya hay una petición abierta',
  no_browser: 'esta ejecución no tiene navegador',
};

export const MAX_MOTIVO = 200;
export const MAX_QUE_HACER = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64url');

/**
 * The runner's pass to one hand-off's channel: an HS256 JWT with role `browser_relay` and the hand-off's id, valid
 * until `expiresAt`. The only place that signs it, so a different key type is a change here alone.
 */
export function relayToken(secret: string, handoffId: string, expiresAt: Date): string {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ role: 'browser_relay', handoff: handoffId, iat: Math.floor(Date.now() / 1000), exp: Math.floor(expiresAt.getTime() / 1000) }));
  return `${head}.${body}.${b64url(createHmac('sha256', secret).update(`${head}.${body}`).digest())}`;
}

export type HandoffOpen = { outcome: 'cancelado'; reason: string } | { handoff: string; openBy: string; relay: { url: string; apikey: string; token: string; topic: string } };

function textOf(v: unknown, name: string, min: number, max: number): string | null {
  if (v === undefined || v === null) return min === 0 ? null : fail(name, min, max);
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length < min || t.length > max) fail(name, min, max);
  return t || null;
}
const fail = (name: string, min: number, max: number): never => {
  throw new Refusal(400, 'bad_request', `${name} is ${min} to ${max} characters`);
};

function handoffOf(id: string): string {
  if (!UUID.test(id)) throw new Refusal(404, 'not_found', 'no such hand-off');
  return id;
}

/** The store's "no such hand-off in this run" (P0002) is a 404; anything else is ours to fail. */
async function inRun<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'P0002') throw new Refusal(404, 'not_found', 'no such hand-off in this run');
    throw e;
  }
}

/** POST /runs/:id/handoffs: the run asks its person for the browser. Refusals come back as `cancelado` with why. */
export async function openHandoff(chat: ChatDeps, jobs: JobDeps, hand: HandoffDeps, caller: string | null, runId: string, body: unknown): Promise<HandoffOpen> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const { run, agent } = await workingRun(chat, jobs, caller, runId, b.nonce);
  // Counted as the database counts it, so a motivo it would refuse is a 400 here, not its error.
  const motivo = textOf(typeof b.motivo === 'string' ? motivoWithoutTags(b.motivo) : b.motivo, 'motivo', 1, MAX_MOTIVO)!;
  const queHacer = textOf(b.que_hacer, 'que_hacer', 0, MAX_QUE_HACER);

  if (!hand.relay) {
    log.warn('engine.handoff.off', { run: run.id, agent: agent.id });
    return { outcome: 'cancelado', reason: 'la vista en directo no está configurada' };
  }
  const opened = await hand.store.open(run.id, motivo, queHacer);
  if ('refused' in opened) {
    log.info('engine.handoff.refused', { run: run.id, agent: agent.id, reason: opened.refused });
    return { outcome: 'cancelado', reason: REFUSALS[opened.refused] ?? 'no se puede pedir ahora' };
  }
  log.info('engine.handoff.opened', { run: run.id, agent: agent.id, handoff: opened.id });
  return {
    handoff: opened.id,
    openBy: opened.openBy,
    relay: {
      url: hand.relay.url,
      apikey: hand.relay.anonKey,
      token: relayToken(hand.relay.jwtSecret, opened.id, new Date(opened.tokenUntil)),
      topic: `handoff:${opened.id}`,
    },
  };
}

/** POST /runs/:id/handoffs/:handoff: the runner's poll; `active` says a person's input arrived since the last one. */
export async function pollHandoff(chat: ChatDeps, jobs: JobDeps, hand: HandoffDeps, caller: string | null, runId: string, handoff: string, body: unknown) {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const { run, agent } = await workingRun(chat, jobs, caller, runId, b.nonce);
  if (typeof b.active !== 'boolean') throw new Refusal(400, 'bad_request', 'active is true or false');
  const id = handoffOf(handoff);
  const polled = await inRun(() => hand.store.poll(id, run.id, b.active as boolean));
  if (polled.status !== 'waiting' && polled.status !== 'live') log.info('engine.handoff.ended', { run: run.id, agent: agent.id, handoff: id, outcome: polled.status });
  return polled;
}

/** POST /runs/:id/handoffs/:handoff/close: the runner is done with it; one still open expires. */
export async function closeHandoff(chat: ChatDeps, jobs: JobDeps, hand: HandoffDeps, caller: string | null, runId: string, handoff: string, body: unknown): Promise<{ ok: true }> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const { run, agent } = await workingRun(chat, jobs, caller, runId, b.nonce);
  const id = handoffOf(handoff);
  await inRun(() => hand.store.close(id, run.id));
  log.info('engine.handoff.ended', { run: run.id, agent: agent.id, handoff: id, outcome: 'closed' });
  return { ok: true };
}

/** The store over Supabase, with the service role. `afterPost` sends the card's push now rather than at the next tick. */
export function supabaseHandoffStore(admin: SupabaseClient, afterPost?: () => void): HandoffStore {
  return {
    async open(runId, motivo, queHacer) {
      const { data, error } = await admin.rpc('open_browser_handoff', { target_run: runId, why: motivo, done_means: queHacer });
      if (error) throw error;
      const out = data as { refused: string } | HandoffOpened;
      if (!('refused' in out)) afterPost?.();
      return out;
    },
    async poll(handoff, runId, active) {
      const { data, error } = await admin.rpc('poll_browser_handoff', { target: handoff, target_run: runId, active });
      if (error) throw error;
      const row = (data as { status: HandoffStatus; reason: string | null }[])[0];
      if (!row) throw new Error('poll_browser_handoff returned no row');
      return { status: row.status, reason: row.reason };
    },
    async close(handoff, runId) {
      const { error } = await admin.rpc('close_browser_handoff', { target: handoff, target_run: runId });
      if (error) throw error;
    },
    async expire() {
      const { data, error } = await admin.rpc('expire_browser_handoffs');
      if (error) throw error;
      return (data as number | null) ?? 0;
    },
  };
}
