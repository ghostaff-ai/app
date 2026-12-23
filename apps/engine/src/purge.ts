// The deletion for good of an organisation closed 30 days ago (docs/plans/ongoing/leave-and-export.md, slice 3), the
// tick's step. What decides whether one is deleted is the database, by its own clock (begin_closing, closing_stands in
// 20261223671000_close_organisation.sql); this deletes what the database can't reach, and its row last.
//
// Every step looks at what is left and deletes that, so a deletion cut anywhere is done again whole by the next tick,
// and nothing is left that no row leads to. Each step takes the organisation's id and finds its own things by it.

import type { SupabaseClient } from '@supabase/supabase-js';
import { AVATARS_BUCKET } from './avatars';
import type { LeftConnection } from './connectionExits';
import { log, nameOnly } from './log';
import type { VaultListing, Vault } from './vault';

export interface PurgeStore {
  /** The next organisation whose day has come, its slip written and this caller's alone for a while; null when there is none. */
  begin(): Promise<{ slip: string; orgId: string } | null>;
  /** Whether it is still to be deleted, asked again before each step; `deleted` is what the last one did. */
  stands(slip: string, orgId: string, deleted: Record<string, number>): Promise<boolean>;
  /** Up to 1,000 of its files, in every bucket. */
  files(orgId: string): Promise<{ bucket: string; name: string }[]>;
  removeFiles(bucket: string, names: string[]): Promise<void>;
  connections(orgId: string): Promise<LeftConnection[]>;
  /** Its row, everything with it, and the slip done, in one go. */
  finish(slip: string, orgId: string, deleted: Record<string, number>): Promise<void>;
}

export interface PurgeDeps {
  store: PurgeStore;
  /** The slip's copy outside the database: a restored backup would have lost it, and brought the organisation back. */
  keepSlip(slip: { id: string; orgId: string }): Promise<void>;
  vault: Pick<Vault, 'remove'> & VaultListing;
  /** Revokes a connection at its provider and deletes it (connectionExits.ts). */
  disconnect(c: LeftConnection): Promise<void>;
  /** Its record in our store, with its agents' users. */
  removeRecord(orgId: string): Promise<number>;
  /** The Google Cloud accounts its agents worked as. */
  removeCloudAccounts(orgId: string): Promise<number>;
  /** Its rows in the usage data. */
  forgetUsage(orgId: string): Promise<void>;
}

/** How many organisations one tick deletes at most. */
export const PURGES_MAX = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A file is its organisation's when a folder of its path is the organisation's id: `<org>/…`, or `orgs/<org>/…`. */
const isFileOf = (orgId: string, name: string) => name.startsWith(`${orgId}/`) || name.startsWith(`orgs/${orgId}/`);

async function removeFiles(store: PurgeStore, orgId: string): Promise<number> {
  let removed = 0;
  let before = '';
  for (;;) {
    const files = await store.files(orgId);
    if (!files.length) return removed;
    const first = `${files[0]!.bucket}/${files[0]!.name}`;
    // The same first file twice: storage said yes and kept it.
    if (first === before) throw new Error('its files are not going');
    before = first;
    for (const f of files) if (!isFileOf(orgId, f.name)) throw new Error('a file of another organisation');
    for (const bucket of new Set(files.map((f) => f.bucket))) {
      const names = files.filter((f) => f.bucket === bucket).map((f) => f.name);
      for (let i = 0; i < names.length; i += 100) await store.removeFiles(bucket, names.slice(i, i + 100));
    }
    removed += files.length;
  }
}

/** Deletes one organisation, whose slip stands. */
async function purge(deps: PurgeDeps, slip: string, orgId: string): Promise<void> {
  if (!UUID.test(orgId)) throw new Error('not an organisation id');
  let deleted: Record<string, number> = {};
  const steps: [string, () => Promise<number>][] = [
    ['slips', async () => (await deps.keepSlip({ id: slip, orgId }), 1)],
    [
      'accounts',
      async () => {
        let ended = 0;
        for (const c of await deps.store.connections(orgId)) {
          try {
            await deps.disconnect(c);
            ended++;
          } catch (e) {
            // Not blocking: its secret goes next, and without it the grant is of no use to anyone.
            log.warn('engine.purge.disconnect.failed', { orgId, provider: c.provider, error: nameOnly(e) });
          }
        }
        return ended;
      },
    ],
    [
      'secrets',
      async () => {
        const names = await deps.vault.namesOf(orgId);
        for (const n of names) await deps.vault.remove(n);
        return names.length;
      },
    ],
    ['files', () => removeFiles(deps.store, orgId)],
    ['recordUsers', () => deps.removeRecord(orgId)],
    ['cloudAccounts', () => deps.removeCloudAccounts(orgId)],
    ['usage', async () => (await deps.forgetUsage(orgId), 0)],
  ];
  for (const [name, step] of steps) {
    if (!(await deps.store.stands(slip, orgId, deleted))) throw new Error('this organisation is not to be deleted');
    deleted = { [name]: await step() };
  }
  await deps.store.finish(slip, orgId, deleted);
  log.info('engine.purge.org.finished', { orgId });
}

/** The tick's step: how many organisations were deleted. One that fails is logged and tried again once its lease is over, behind the rest. */
export async function purgeClosed(deps: PurgeDeps, max = PURGES_MAX): Promise<number> {
  let done = 0;
  for (let tries = 0; tries < max; tries++) {
    const next = await deps.store.begin();
    if (!next) break;
    try {
      await purge(deps, next.slip, next.orgId);
      done++;
    } catch (e) {
      log.error('engine.purge.org.failed', { orgId: next.orgId, error: nameOnly(e) });
    }
  }
  return done;
}

export interface AccountPurgeStore {
  /** The next person whose day has come, their deletion begun and this caller's alone for a while; null when there is none. */
  begin(): Promise<string | null>;
  /** Up to 100 of their photos. */
  photos(person: string): Promise<string[]>;
  removePhotos(names: string[]): Promise<void>;
  /** Their names in the chats, their sign-in and everything that hangs from it, in one go; refused before their day. */
  finish(person: string): Promise<void>;
}

export interface AccountPurgeDeps {
  store: AccountPurgeStore;
  /** As an organisation's slip: the id alone, outside the database. */
  keepSlip(person: string): Promise<void>;
}

/** How many accounts one tick deletes at most. */
export const ACCOUNT_PURGES_MAX = 20;

/** The tick's step for accounts deleted 30 days ago: how many went. One that fails waits behind the rest, as an organisation's. */
export async function purgeAccounts(deps: AccountPurgeDeps, max = ACCOUNT_PURGES_MAX): Promise<number> {
  let done = 0;
  for (let tries = 0; tries < max; tries++) {
    const person = await deps.store.begin();
    if (!person) break;
    try {
      if (!UUID.test(person)) throw new Error('not a person id');
      await deps.keepSlip(person);
      let before = '';
      for (;;) {
        const photos = await deps.store.photos(person);
        if (!photos.length) break;
        if (photos[0] === before) throw new Error('their photos are not going');
        before = photos[0]!;
        if (photos.some((n) => !n.startsWith(`${person}/`))) throw new Error('a photo of someone else');
        await deps.store.removePhotos(photos);
      }
      await deps.store.finish(person);
      done++;
      log.info('engine.purge.account.finished', {});
    } catch (e) {
      log.error('engine.purge.account.failed', { personId: person, error: nameOnly(e) });
    }
  }
  return done;
}

export function supabaseAccountPurgeStore(admin: SupabaseClient): AccountPurgeStore {
  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw error;
    return data as T;
  };
  return {
    begin: () => call<string | null>('begin_account_closing', {}),
    photos: (person) => call<string[]>('account_photos', { person }),
    async removePhotos(names) {
      const { error } = await admin.storage.from(AVATARS_BUCKET).remove(names);
      if (error) throw error;
    },
    finish: (person) => call('finish_account_closing', { person }),
  };
}

/** The store over Supabase with the service role. */
export function supabasePurgeStore(admin: SupabaseClient): PurgeStore {
  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw error;
    return data as T;
  };
  return {
    async begin() {
      const [row] = await call<{ slip: string; org_id: string }[]>('begin_closing', {});
      return row ? { slip: row.slip, orgId: row.org_id } : null;
    },
    stands: async (slip, orgId, deleted) => (await call<boolean>('closing_stands', { target_slip: slip, target_org: orgId, deleted })) === true,
    async files(orgId) {
      const rows = await call<{ bucket_id: string; name: string }[]>('organisation_objects', { target_org: orgId, max_rows: 1000 });
      return rows.map((r) => ({ bucket: r.bucket_id, name: r.name }));
    },
    async removeFiles(bucket, names) {
      const { error } = await admin.storage.from(bucket).remove(names);
      if (error) throw error;
    },
    async connections(orgId) {
      const { data, error } = await admin.from('connections').select('id, org_id, kind, provider, method').eq('org_id', orgId);
      if (error) throw error;
      return (data ?? []).map((r) => ({ id: r.id, orgId: r.org_id, kind: r.kind, provider: r.provider, method: r.method }));
    },
    finish: (slip, orgId, deleted) => call('finish_closing', { target_slip: slip, target_org: orgId, deleted }),
  };
}

/** Keeps the slips in a private bucket of this environment's own project: ids and the moment, never a name. */
export function slipsBucket(opts: {
  bucket: string;
  http(req: { method: 'POST'; url: string; body: string; headers: Record<string, string> }): Promise<{ status: number }>;
  now?: () => Date;
}): { organisation: PurgeDeps['keepSlip']; account: AccountPurgeDeps['keepSlip'] } {
  const keep = async (folder: string, slip: Record<string, string>) => {
    const at = opts.now?.() ?? new Date();
    // Each try keeps its own: the engine may add to this bucket and change nothing in it.
    const res = await opts.http({
      method: 'POST',
      url: `https://storage.googleapis.com/upload/storage/v1/b/${opts.bucket}/o?uploadType=media&name=${encodeURIComponent(`${folder}/${at.getTime()}.json`)}`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...slip, deletedFrom: at.toISOString() }),
    });
    if (res.status !== 200) throw new Error(`the slip could not be kept: ${res.status}`);
  };
  return {
    organisation: ({ id, orgId }) => keep(`organisations/${orgId}`, { slip: id, orgId }),
    account: (person) => keep(`accounts/${person}`, { person }),
  };
}
