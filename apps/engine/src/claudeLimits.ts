// A Claude subscription's limits, asked for when nobody knows them yet (Empresa › IA). We only learn a
// subscription's 5-hour and weekly limits from what Claude Code reports while it answers (claudeWriter.ts), so
// an account the agents never got to (one lower in the order) showed no bar at all. Here the engine makes the
// smallest call it can on that subscription, through the unmodified Claude Code like every other use of it: one
// word from the cheapest model, no tools, nothing kept. Its `rate_limit_event` lines are the reading, saved on the
// account like a chat reply's. It is not counted as a use: it is the account's card asking, not an agent working.
//
// A call is made only when the account has no week, or its week has started again since it was read, and at most
// once per account every CHECK_EVERY_MS on this instance, so opening Empresa repeatedly spends nothing more.

import { type Limits, limitsFromEvent, limitsFromRow, limitsToRow, mergeLimits } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CLAUDE_SLOTS, makeHome, type PrintRunner, type Slots } from './claudeCode';
import { Refusal } from './connections';
import { log, nameOnly } from './log';
import { readAiSecret, type Vault } from './vault';

/** The cheapest model: the call is for its limits, not its answer. */
export const PROBE_MODEL = 'claude-haiku-5-5';
/** How often one account may be asked on one instance. */
export const CHECK_EVERY_MS = 15 * 60_000;
const PROBE_TIMEOUT_MS = 60_000;

export interface LimitsStore {
  /** The organisation's Claude subscription by its id, with the limits read last; null when it is not one. */
  claudeAccount(orgId: string, connectionId: string): Promise<{ limits: Limits } | null>;
  saveLimits(orgId: string, connectionId: string, limits: Limits): Promise<void>;
}

export interface ClaudeLimitsDeps {
  store: LimitsStore;
  vault: Pick<Vault, 'get'>;
  run: PrintRunner;
  slots?: Slots;
  now?: () => Date;
}

/** Whether a reading still says where the week stands: it has one, and its reset has not passed. */
export function knowsWeek(limits: Limits, now: Date): boolean {
  const week = limits.sevenDay;
  if (!week) return false;
  return !week.resetsAt || Date.parse(week.resetsAt) > now.getTime();
}

/** Claude Code's arguments for the call: the cheapest model, no tools, no MCP server, nothing on disk. */
export function probeArgs(): string[] {
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    PROBE_MODEL,
    '--system-prompt',
    'Contesta solo «ok».',
    '--tools',
    '',
    '--strict-mcp-config',
    '--no-session-persistence',
  ];
}

/**
 * The function the route calls: the account's limits, read now if nobody knows its week. Null when
 * Claude Code reported none. Refuses an account that is not a Claude subscription of this organisation,
 * a token Anthropic turned down, and a moment when every Claude Code slot is busy.
 */
export function claudeLimits(deps: ClaudeLimitsDeps) {
  const now = deps.now ?? (() => new Date());
  const tried = new Map<string, number>();
  const running = new Map<string, Promise<Limits | null>>();

  async function check(orgId: string, connectionId: string): Promise<Limits | null> {
    const account = await deps.store.claudeAccount(orgId, connectionId);
    if (!account) throw new Refusal(404, 'not_found', 'no such Claude subscription');
    if (knowsWeek(account.limits, now())) return account.limits;
    const last = tried.get(connectionId);
    if (last !== undefined && now().getTime() - last < CHECK_EVERY_MS) return account.limits.sevenDay ? account.limits : null;
    const token = await readAiSecret(deps.vault, orgId, { id: connectionId, provider: 'claude' });
    if (!token) throw new Refusal(409, 'no_token', 'the subscription has nothing in the vault');
    const release = (deps.slots ?? CLAUDE_SLOTS).tryTake();
    if (!release) throw new Refusal(503, 'busy', 'every claude code slot is busy');
    tried.set(connectionId, now().getTime());
    let read: { limits: Limits | null; refused: boolean };
    try {
      read = await probe(deps.run, token);
    } finally {
      release();
    }
    if (read.limits) {
      await deps.store.saveLimits(orgId, connectionId, mergeLimits(account.limits, read.limits)!);
      log.info('engine.claudeLimits.read.ok', { orgId, connectionId });
      return mergeLimits(account.limits, read.limits);
    }
    if (read.refused) throw new Refusal(409, 'refused', 'anthropic refused the subscription');
    log.warn('engine.claudeLimits.read.none', { orgId, connectionId });
    return null;
  }

  return (orgId: string, connectionId: string): Promise<Limits | null> => {
    // Two screens asking at once share one call.
    const key = `${orgId}:${connectionId}`;
    const current = running.get(key);
    if (current) return current;
    const p = check(orgId, connectionId).finally(() => running.delete(key));
    running.set(key, p);
    return p;
  };
}

/** One tiny `claude -p` on the token: what limits it reported, and whether Anthropic refused it. */
async function probe(run: PrintRunner, token: string): Promise<{ limits: Limits | null; refused: boolean }> {
  const home = await makeHome();
  try {
    const child = run(probeArgs(), { home: home.path, token, stdin: 'ok' });
    const timer = setTimeout(() => void child.kill(), PROBE_TIMEOUT_MS);
    let limits: Limits | null = null;
    let refused = false;
    try {
      for await (const line of child.lines) {
        let event: { type?: string; is_error?: boolean; api_error_status?: number };
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (event.type === 'rate_limit_event') limits = mergeLimits(limits, limitsFromEvent(event));
        else if (event.type === 'result' && event.is_error) refused = event.api_error_status === 401 || event.api_error_status === 403;
      }
      await child.done;
    } catch (e) {
      log.warn('engine.claudeLimits.probe.failed', { error: nameOnly(e) });
    } finally {
      clearTimeout(timer);
      await child.kill();
    }
    return { limits, refused };
  } finally {
    await home.remove().catch(() => {});
  }
}

/** The LimitsStore over Supabase with the service role. */
export function supabaseLimitsStore(admin: SupabaseClient): LimitsStore {
  return {
    async claudeAccount(orgId, connectionId) {
      const { data, error } = await admin
        .from('connections')
        .select('limits')
        .eq('org_id', orgId)
        .eq('id', connectionId)
        .eq('kind', 'ai')
        .eq('provider', 'claude')
        .maybeSingle<{ limits: unknown }>();
      if (error) throw error;
      return data ? { limits: limitsFromRow(data.limits) } : null;
    },
    async saveLimits(orgId, connectionId, limits) {
      const { error } = await admin.from('connections').update({ limits: limitsToRow(limits) }).eq('org_id', orgId).eq('id', connectionId).eq('kind', 'ai');
      if (error) throw error;
    },
  };
}
