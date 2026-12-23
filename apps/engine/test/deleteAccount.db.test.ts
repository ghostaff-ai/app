// Accounts deleted 30 days ago, against a real Postgres (20261223672000_delete_account.sql). Skipped unless a database
// is given; CI's database lane gives one. Against the local Supabase (`pnpm db:start`): `pnpm test:db`.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AccountPurgeDeps, purgeAccounts, supabaseAccountPurgeStore } from '../src/purge';
import { accessToken } from './signIn';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('accounts whose day has come, on Postgres', () => {
  let admin: SupabaseClient;
  const people: string[] = [];
  const person = async () => {
    const { data, error } = await admin.auth.admin.createUser({ email: `gone-${randomUUID()}@example.test`, email_confirm: true });
    if (error) throw error;
    people.push(data.user.id);
    return data.user.id;
  };
  const close = async (id: string) => {
    const { error } = await admin.rpc('close_account_again_after_restore', { person: id, closed: new Date(Date.now() - 40 * 86_400_000).toISOString() });
    if (error) throw error;
  };
  /** The one that failed free again, as 15 minutes later. */
  const later = async () => void (await admin.from('account_closings').update({ leased_until: null }).in('user_id', people));
  const exists = async (id: string) => !!(await admin.auth.admin.getUserById(id)).data.user;

  /** Its photos stood in for, as CI's lane has no Storage; and only this test's people, on a shared database. */
  const world = (mine: string[]) => {
    const photos = mine.map((p) => `${p}/a.jpg`);
    const slips: string[] = [];
    const real = supabaseAccountPurgeStore(admin);
    const deps: AccountPurgeDeps = {
      store: {
        ...real,
        begin: async () => {
          const { data, error } = await admin.from('account_closings').select('user_id').lte('closes_on', new Date().toISOString());
          if (error) throw error;
          if (data.some((c) => !mine.includes(c.user_id as string))) throw new Error('an account that isn’t this test’s is due here');
          return real.begin();
        },
        photos: async (p) => photos.filter((n) => n.startsWith(p)),
        removePhotos: async (names) => void photos.splice(0, photos.length, ...photos.filter((n) => !names.includes(n))),
      },
      keepSlip: async (p) => void slips.push(p),
    };
    return { deps, photos, slips };
  };

  beforeAll(() => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
  });
  afterAll(async () => {
    for (const id of people) await admin.auth.admin.deleteUser(id);
  });

  it('deletes them, whoever’s fails holding back no other, and it goes the next time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const [a, b, open] = [await person(), await person(), await person()];
    await close(a);
    await close(b);
    const { deps, photos, slips } = world([a, b]);
    const { removePhotos } = deps.store;
    deps.store.removePhotos = vi.fn(removePhotos).mockRejectedValueOnce(new Error('cut'));
    expect(await purgeAccounts(deps)).toBe(1);
    expect(photos).toHaveLength(1);
    expect(await purgeAccounts(deps)).toBe(0);
    await later();
    expect(await purgeAccounts(deps)).toBe(1);
    expect(photos).toEqual([]);
    expect([await exists(a), await exists(b), await exists(open)]).toEqual([false, false, true]);
    expect(new Set(slips)).toEqual(new Set([a, b]));
    expect(await purgeAccounts(deps)).toBe(0);
  });

  it('touches nobody before their day, nor another’s photo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const a = await person();
    await close(a);
    const { deps } = world([a]);
    await admin.from('account_closings').update({ closes_on: new Date(Date.now() + 60_000).toISOString() }).eq('user_id', a);
    expect(await purgeAccounts(deps)).toBe(0);
    await admin.from('account_closings').update({ closes_on: new Date(Date.now() - 60_000).toISOString() }).eq('user_id', a);
    await later();
    deps.store.photos = async () => [`${randomUUID()}/a.jpg`];
    const removePhotos = vi.fn(async () => {});
    deps.store.removePhotos = removePhotos;
    expect(await purgeAccounts(deps)).toBe(0);
    expect(removePhotos).not.toHaveBeenCalled();
    expect(await exists(a)).toBe(true);
  });

  it('is asked for right after signing in with the code of an email, as Auth really writes it, and kept', async () => {
    const { data: who } = await admin.auth.admin.getUserById(await person());
    const token = await accessToken(url!, key!, who.user!.email!);
    const theirs = createClient(url!, key!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    expect((await theirs.rpc('delete_my_account')).error).toBeNull();
    expect((await theirs.rpc('keep_my_account')).data).toEqual([]);
  });

  describe('two people at once', () => {
    const orgs: string[] = [];
    const must = async <T>(p: PromiseLike<{ data: T; error: unknown }>) => {
      const { data, error } = await p;
      if (error) throw error;
      return data;
    };
    /** As each of them, with their own session. */
    const as = async (id: string) => {
      const { data } = await admin.auth.admin.getUserById(id);
      const token = await accessToken(url!, key!, data.user!.email!);
      return createClient(url!, key!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    };
    const space = async (members: [string, 'owner' | 'member'][]) => {
      const id = randomUUID();
      orgs.push(id);
      await must(admin.from('organizations').insert({ id, slug: `d-${id.slice(0, 8)}`, name: 'Carrera' }));
      await must(admin.from('memberships').insert(members.map(([user_id, role]) => ({ org_id: id, user_id, role, display_name: 'X' }))));
      return id;
    };
    afterAll(async () => void (await admin.from('organizations').delete().in('id', orgs)));

    it('an owner closes it while a member deletes their account: it is still the owner’s, and only theirs, to bring back', async () => {
      // Rounds: each pair races.
      for (let i = 0; i < 6; i++) {
        const [a, b] = [await person(), await person()];
        const org = await space([[a, 'owner'], [b, 'member']]);
        const [asA, asB] = await Promise.all([as(a), as(b)]);
        await Promise.all([must(asA.rpc('close_organization', { target_org: org, typed_name: 'Carrera' })), must(asB.rpc('delete_my_account'))]);
        expect(await must(admin.from('closing_members').select('user_id').eq('org_id', org))).toEqual([{ user_id: a }]);
        expect(await must(admin.from('account_closings').select('closed_orgs').eq('user_id', b))).toEqual([{ closed_orgs: [] }]);
      }
    }, 60_000);
  });
});
