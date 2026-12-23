// The accounts a person connected, once they leave the organisation (docs/plans/ongoing/leave-and-export.md, decision
// 4: the permission was theirs). The database queues them as the membership goes (end_membership, migration
// 20261223600000_member_leaves.sql); the tick revokes each with its provider, empties the vault and deletes the row,
// through the same functions an owner's «Desconectar» uses. The row's deletion takes it off the queue.

import type { SupabaseClient } from '@supabase/supabase-js';
import { type AccountDeps, endAccount, isAccountProvider } from './accounts';
import { type BankDeps, endBank } from './banks';
import { type BrokerDeps, endLogin } from './brokers';
import { type Deps as ConnectionDeps, endAi } from './connections';
import { log, nameOnly } from './log';
import { endMailbox, type MailboxDeps } from './mailboxes';
import { endMailSource, type MyInvestorDeps } from './myInvestorTools';

/** An account waiting to be disconnected. */
export interface LeftConnection {
  id: string;
  orgId: string;
  kind: 'ai' | 'account';
  provider: string;
  method: string;
}

export interface ConnectionExits {
  /** Up to `max` accounts whose person left, oldest first. One someone else connected again meanwhile, or whose person is back, is forgotten, not returned. */
  due(max: number): Promise<LeftConnection[]>;
  /** Sends one that failed to the back of the queue, so it never holds up the rest. */
  postpone(id: string): Promise<void>;
}

export interface ConnectionExitDeps {
  exits: ConnectionExits;
  connections: Pick<ConnectionDeps, 'store' | 'vault'>;
  accounts: AccountDeps;
  mailboxes: MailboxDeps;
  banks: BankDeps;
  brokers: BrokerDeps;
  myInvestor: MyInvestorDeps;
}

/** How many accounts one tick disconnects at most. */
export const CONNECTION_EXITS_MAX = 20;

/** Its row is there, as the queue goes with it: an account its own store doesn't read is a fault, not one already gone. */
function found(ended: boolean): void {
  if (!ended) throw new Error('its row could not be read');
}

/** Disconnects one: revoked at its provider, then its secret and its row. */
export async function end(deps: ConnectionExitDeps, c: LeftConnection): Promise<void> {
  if (c.kind === 'ai') return endAi(deps.connections, c.orgId, c.id);
  switch (c.method) {
    case 'imap':
      return found(await endMailbox(deps.mailboxes, c.orgId, c.id));
    case 'psd2':
      return found(await endBank(deps.banks, c.orgId, c.id));
    case 'login':
      return found(await endLogin(deps.brokers, c.orgId, { pendings: false }));
    case 'mail':
      return endMailSource(deps.myInvestor, c.orgId);
    case 'oauth':
    case 'mcp':
      if (!isAccountProvider(c.provider)) throw new Error('an account of an unknown provider');
      return endAccount(deps.accounts, c.orgId, c.provider);
    default:
      throw new Error('an account connected in an unknown way');
  }
}

/**
 * The tick's step: how many went. Read one at a time, just before it goes, so one an owner connects again meanwhile is
 * left alone. One that fails is logged and goes to the back; seen again, everything had its turn in this tick.
 */
export async function endLeftConnections(deps: ConnectionExitDeps, max = CONNECTION_EXITS_MAX): Promise<number> {
  let ended = 0;
  const seen = new Set<string>();
  while (seen.size < max) {
    const [c] = await deps.exits.due(1);
    if (!c || seen.has(c.id)) break;
    seen.add(c.id);
    try {
      await end(deps, c);
      ended++;
      log.info('engine.connection.exit.finished', { orgId: c.orgId, provider: c.provider });
    } catch (e) {
      log.error('engine.connection.exit.failed', { orgId: c.orgId, provider: c.provider, error: nameOnly(e) });
      await deps.exits.postpone(c.id);
    }
  }
  return ended;
}

/** The queue over Supabase with the service role. */
export function supabaseConnectionExits(admin: SupabaseClient): ConnectionExits {
  return {
    async due(max) {
      const { data, error } = await admin.rpc('connection_exits_due', { max_rows: max });
      if (error) throw error;
      return ((data ?? []) as { id: string; org_id: string; kind: LeftConnection['kind']; provider: string; method: string }[]).map((r) => ({
        id: r.id,
        orgId: r.org_id,
        kind: r.kind,
        provider: r.provider,
        method: r.method,
      }));
    },
    async postpone(id) {
      const { error } = await admin.from('connection_exits').update({ queued_at: new Date().toISOString() }).eq('connection_id', id);
      if (error) throw error;
    },
  };
}
