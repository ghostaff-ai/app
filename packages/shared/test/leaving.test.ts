import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { MyOrganization } from '../src/models';
import { accountSpaces, keepMyAccount, needsFreshSignIn } from '../src/services';

const space = (id: string): MyOrganization => ({ id, slug: id, name: id, kind: 'company', role: 'owner', displayName: 'Ana' });

/** The memberships of everyone but `me`, as PostgREST gives them back. */
function client(rows: { org_id: string; user_id: string; role: string }[]) {
  let found = rows;
  const query = {
    select: () => query,
    in: (_: string, ids: string[]) => ((found = found.filter((r) => ids.includes(r.org_id))), query),
    neq: (_: string, me: string) => ((found = found.filter((r) => r.user_id !== me)), query),
    returns: () => Promise.resolve({ data: found, error: null }),
  };
  return { from: () => query } as unknown as SupabaseClient;
}

describe('what deleting an account does to its spaces', () => {
  it('tells the ones the person is alone in, the ones only they own, and the ones that go on', async () => {
    const rows = [
      { org_id: 'sola', user_id: 'me', role: 'owner' },
      { org_id: 'taller', user_id: 'me', role: 'owner' },
      { org_id: 'taller', user_id: 'bea', role: 'member' },
      { org_id: 'panaderia', user_id: 'me', role: 'member' },
      { org_id: 'panaderia', user_id: 'ana', role: 'owner' },
    ];
    const found = await accountSpaces(client(rows), 'me', [space('sola'), space('taller'), space('panaderia')]);
    expect([found.alone, found.onlyOwner, found.shared].map((s) => s.map((o) => o.id))).toEqual([['sola'], ['taller'], ['panaderia']]);
  });
});

describe('bringing an account back', () => {
  const rpc = (data: unknown) => ({ rpc: () => Promise.resolve({ data, error: null }) }) as unknown as SupabaseClient;

  it('says which spaces don’t come back', async () => {
    expect(await keepMyAccount(rpc(['Taller', null]))).toEqual(['Taller', null]);
    expect(await keepMyAccount(rpc([]))).toEqual([]);
  });
});

it('knows a refusal for an old sign-in from any other', () => {
  expect(needsFreshSignIn({ code: '42501', hint: 'reauthenticate' })).toBe(true);
  expect(needsFreshSignIn({ code: '42501', hint: null })).toBe(false);
  expect(needsFreshSignIn(new Error('x'))).toBe(false);
});
