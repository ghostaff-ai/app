// The bank and broker secrets whose row went (migration 20261211300000_connection_secret_orphans.sql): an
// organisation deleted whole takes its banks', its broker's and its logins in progress's rows with it, and a
// secret written whose row then failed to be written has none. Each is queued (a row that goes, by trigger; a
// secret about to be written, by the engine, before it writes it), and the tick removes from the vault the ones
// nothing leads to any more (personal-finance.md, final review).

import type { SupabaseClient } from '@supabase/supabase-js';
import { log, nameOnly } from './log';
import { bankSecretName, loginSecretName, pendingLoginSecretName, type Vault } from './vault';

/** A queued secret: what the vault names it after (a bank's name, a broker's provider, a login in progress's id). */
export interface ConnectionSecretOrphan {
  orgId: string;
  kind: 'bank' | 'login' | 'login-pending';
  key: string;
}

/** The queue of bank and broker secrets. */
export interface ConnectionSecretOrphans {
  /** Queues a secret about to be written (or restarts its wait): its row, if it fails to be written, never leaves it behind. */
  queue(o: ConnectionSecretOrphan): Promise<void>;
  /** Up to `max` secrets queued before `queuedBefore` that nothing leads to any more, oldest first. */
  due(max: number, queuedBefore: Date): Promise<ConnectionSecretOrphan[]>;
  /** Takes one off the queue, once the vault no longer has it. */
  forget(o: ConnectionSecretOrphan): Promise<void>;
  /** Sends one the vault refused to the back of the queue, so it never holds up the rest. */
  postpone(o: ConnectionSecretOrphan): Promise<void>;
}

/** How many secrets one tick removes at most. */
export const CONNECTION_SECRET_SWEEP_MAX = 50;

/**
 * How long a queued secret waits before it is due: a connect under way (the secret queued and written, its row
 * not yet) has finished well before, and a login in progress (ten minutes at most) has its row by then.
 */
export const CONNECTION_SECRET_GRACE_MS = 15 * 60_000;

/** The vault's name of a queued secret. */
export function secretNameOf(o: ConnectionSecretOrphan): string {
  if (o.kind === 'bank') return bankSecretName(o.orgId, o.key);
  if (o.kind === 'login') return loginSecretName(o.orgId, o.key);
  return pendingLoginSecretName(o.orgId, o.key);
}

/**
 * The tick's sweep: the secrets nothing leads to any more go from the vault. One the vault fails to remove goes to
 * the back of the queue, logged, and the rest still go. How many went.
 */
export async function sweepConnectionSecrets(
  orphans: ConnectionSecretOrphans,
  vault: Pick<Vault, 'remove'>,
  now: Date = new Date(),
  max = CONNECTION_SECRET_SWEEP_MAX,
): Promise<number> {
  let removed = 0;
  for (const o of await orphans.due(max, new Date(now.getTime() - CONNECTION_SECRET_GRACE_MS))) {
    try {
      await vault.remove(secretNameOf(o));
    } catch (e) {
      log.error('engine.connection.secret.sweep.failed', { orgId: o.orgId, kind: o.kind, error: nameOnly(e) });
      await orphans.postpone(o).catch((p: unknown) => log.error('engine.connection.secret.postpone.failed', { orgId: o.orgId, kind: o.kind, error: nameOnly(p) }));
      continue;
    }
    await orphans.forget(o);
    removed++;
  }
  return removed;
}

/** The queue over Supabase with the service role. */
export function supabaseConnectionSecretOrphans(admin: SupabaseClient): ConnectionSecretOrphans {
  const row = (o: ConnectionSecretOrphan) => ({ org_id: o.orgId, kind: o.kind, key: o.key });
  return {
    async queue(o) {
      const { error } = await admin.from('connection_secret_orphans').upsert({ ...row(o), queued_at: new Date().toISOString() }, { onConflict: 'org_id,kind,key' });
      if (error) throw error;
    },
    async due(max, queuedBefore) {
      const { data, error } = await admin.rpc('connection_secret_orphans_due', { max_rows: max, queued_before: queuedBefore.toISOString() });
      if (error) throw error;
      return ((data ?? []) as { org_id: string; kind: ConnectionSecretOrphan['kind']; key: string }[]).map((r) => ({ orgId: r.org_id, kind: r.kind, key: r.key }));
    },
    async forget(o) {
      const { error } = await admin.from('connection_secret_orphans').delete().match(row(o));
      if (error) throw error;
    },
    async postpone(o) {
      const { error } = await admin.from('connection_secret_orphans').update({ queued_at: new Date().toISOString() }).match(row(o));
      if (error) throw error;
    },
  };
}
