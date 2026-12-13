// Dirección proposing a way in (docs/plans/ongoing/direccion-goes-after-you.md): connect the mail,
// forward from WhatsApp, share from any app, its questions. The model judges when it pays off; the
// engine keeps the promises: one proposal at a time, never one already in place, and never again
// after a no. A proposal becomes a card under Dirección's message (WayInPart); the person answers it
// in the app (answer_way_in), and the app reads the answer from `ways_in`.

import {
  type OrganizationKind,
  WAY_BENEFIT_CHARS,
  WAY_KEYS,
  type WayAnswer,
  type WayFacts,
  type WayInPart,
  type WayInRow,
  type WayKey,
  WAYS_IN,
  isWayKey,
  wayDone,
  wayOf,
} from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { log, nameOnly } from './log';
import { type AgentTools, step, type ToolOutcome, type ToolSpec } from './tools';

export const WAY_TOOL = 'proponer_entrada';

/** No proposal sooner than this after the last one, of any way. */
export const WAY_GAP_MS = 3 * 24 * 3_600_000;

/** The database as ways in need it (service role). */
export interface WaysInStore {
  rows(orgId: string): Promise<WayInRow[]>;
  /** Records a proposal to `userId`: a way not answered yet, or answered «yes», is proposed again; a no or a way done never. */
  offer(orgId: string, way: WayKey, userId: string): Promise<void>;
  /** What is in place already, for this space and person. */
  facts(orgId: string, userId: string): Promise<WayFacts>;
}

export const WAY_SPEC: ToolSpec = {
  name: WAY_TOOL,
  description:
    'Propose one way for what the person lives to reach you, as a card under your message with «Vamos» and «No, gracias». ' +
    `Ways: ${WAYS_IN.map((w) => `${w.key} (${w.name})`).join(', ')}. ` +
    'Propose one only when the conversation shows what they would gain (they lost a mail → correo; they keep pasting things → compartir), at most one per reply, never in the middle of the interview, and never again after a no: the engine refuses those. ' +
    `beneficio is one line in Spanish, for this person, with what they gain, up to ${WAY_BENEFIT_CHARS} characters: «si conectas el correo, cada mañana te digo qué pide respuesta». Write your message as usual; the card goes under it.`,
  input_schema: {
    type: 'object',
    properties: {
      entrada: { type: 'string', enum: [...WAY_KEYS] },
      beneficio: { type: 'string' },
    },
    required: ['entrada', 'beneficio'],
  },
};

/** What the main agent's lines say about ways in, when it has the tool. */
export const WAYS_LINE =
  `Llevas a la persona hacia lo que te falta para trabajar por ella, de una en una y por lo que gana: cuando la conversación muestre el beneficio, propón una forma de entrar con ${WAY_TOOL}. ` +
  'Si dice que no, no insistas: no se lo vuelvas a proponer.';

const fail = (content: string): ToolOutcome => ({ content, isError: true });

export interface WayContext {
  orgId: string;
  kind: OrganizationKind;
  userId: string;
  /** Whether the interview is going on with topics left, read when the proposal is made: no proposals in the middle of it. */
  interviewing: () => Promise<boolean>;
  now: number;
}

/**
 * Dirección's proposal, checked and recorded: the card to put under its message, or why not, in
 * words it reads. `already` is a card this message has, so one per reply.
 */
export async function proposeWayIn(
  store: WaysInStore,
  ctx: WayContext,
  input: unknown,
  already: WayInPart | undefined,
): Promise<{ part?: WayInPart; outcome: ToolOutcome }> {
  if (already) return { outcome: fail('Ya hay una propuesta en este mensaje: una cada vez.') };
  const args = (typeof input === 'object' && input !== null ? input : {}) as { entrada?: unknown; beneficio?: unknown };
  if (!isWayKey(args.entrada)) return { outcome: fail(`entrada tiene que ser una de: ${WAY_KEYS.join(', ')}.`) };
  const way = wayOf(args.entrada);
  const benefit = typeof args.beneficio === 'string' ? args.beneficio.trim() : '';
  if (!benefit || benefit.length > WAY_BENEFIT_CHARS || /https?:\/\//i.test(benefit)) {
    return { outcome: fail(`beneficio tiene que ser una frase de hasta ${WAY_BENEFIT_CHARS} caracteres, sin enlaces.`) };
  }
  if (!way.spaces.includes(ctx.kind)) return { outcome: fail(`${way.name} no es para este espacio.`) };
  if (await ctx.interviewing()) {
    return { outcome: fail('Ahora no: estás en medio de la entrevista. No la termines por esto: sigue con ella y propónlo cuando acabe.') };
  }

  const [rows, facts] = await Promise.all([store.rows(ctx.orgId), store.facts(ctx.orgId, ctx.userId)]);
  const row = rows.find((r) => r.way === way.key);
  if (wayDone(way, facts, row?.answer ?? null)) return { outcome: fail(`${way.name}: ya lo tiene. No lo propongas.`) };
  if (row?.answer === 'no') return { outcome: fail(`${way.name}: ya te dijo que no. No se lo vuelvas a proponer.`) };
  const last = Math.max(0, ...rows.map((r) => Date.parse(r.offeredAt) || 0));
  if (ctx.now - last < WAY_GAP_MS) return { outcome: fail('Ya le propusiste una forma de entrar hace menos de tres días. Espera, y sigue con lo que te pida.') };

  await store.offer(ctx.orgId, way.key, ctx.userId);
  return {
    part: { type: 'way_in', way: way.key, benefit },
    outcome: { content: 'Propuesta puesta debajo de tu mensaje, con «Vamos» y «No, gracias». No la repitas en el texto.', isError: false },
  };
}

/**
 * The tool for one reply of the main agent's: a proposal comes back with its card on the outcome
 * (ToolOutcome.card), which the reply puts under its text. One per reply.
 */
export function wayTools(store: WaysInStore, ctx: Omit<WayContext, 'now'> & { now: () => number }): AgentTools {
  let proposed: WayInPart | undefined;
  return {
    specs: [WAY_SPEC],
    accounts: [],
    accountProviders: [],
    stepFor: () => step('Preparando una propuesta', 'decision'),
    writes: () => false,
    actionFor: (name) => name,
    async run(name, input) {
      if (name !== WAY_TOOL) return fail(`No tengo la herramienta ${name}.`);
      let r: Awaited<ReturnType<typeof proposeWayIn>>;
      try {
        r = await proposeWayIn(store, { ...ctx, now: ctx.now() }, input, proposed);
      } catch (e) {
        // The reply goes on without the card: a database hiccup costs the proposal, not the answer.
        log.error('engine.waysIn.propose.failed', { error: nameOnly(e) });
        return fail('No he podido proponerlo ahora. Sigue sin la propuesta y no lo menciones.');
      }
      if (r.part) proposed = r.part;
      return r.part ? { ...r.outcome, card: r.part } : r.outcome;
    },
  };
}

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

/** The WaysInStore over Supabase with the service role. */
export function supabaseWaysInStore(admin: SupabaseClient): WaysInStore {
  return {
    async rows(orgId) {
      const data = check(await admin.from('ways_in').select('way, offered_at, answer').eq('org_id', orgId)) as Array<{
        way: string;
        offered_at: string;
        answer: string | null;
      }> | null;
      return (data ?? []).filter((r) => isWayKey(r.way)).map((r) => ({ way: r.way as WayKey, offeredAt: r.offered_at, answer: r.answer as WayAnswer | null }));
    },
    async offer(orgId, way, userId) {
      // A no or a way done is never reopened: only an unanswered row, or a «yes», is proposed again.
      const updated = check(
        await admin
          .from('ways_in')
          .update({ offered_at: new Date().toISOString(), offered_to: userId, answer: null, answered_at: null, answered_by: null })
          .eq('org_id', orgId)
          .eq('way', way)
          .or('answer.is.null,answer.eq.yes')
          .select('way'),
      ) as unknown[] | null;
      if ((updated ?? []).length) return;
      check(await admin.from('ways_in').upsert({ org_id: orgId, way, offered_to: userId }, { onConflict: 'org_id,way', ignoreDuplicates: true }));
    },
    async facts(orgId, userId) {
      const [connections, links, checkIns] = await Promise.all([
        admin.from('connections').select('provider').eq('org_id', orgId).eq('status', 'ok'),
        admin.from('channel_links').select('channel').eq('user_id', userId).eq('channel', 'whatsapp'),
        admin.from('agent_routines').select('id').eq('org_id', orgId).eq('created_by', userId).not('check_in', 'is', null).limit(1),
      ]);
      const providers = ((check(connections) ?? []) as Array<{ provider: string }>).map((c) => c.provider);
      return { providers, whatsapp: ((check(links) ?? []) as unknown[]).length > 0, checkIn: ((check(checkIns) ?? []) as unknown[]).length > 0 };
    },
  };
}
