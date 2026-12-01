// The memory's projection (recordStore.ts, `supabaseMemoryStore`) against a real Postgres, skipped
// unless one is given. memory.test.ts drives this store's fake; this checks the database keeps a note
// over the limit the way that fake assumes (memory-note-over-limit.md): marked with its blob and
// length, the version that fitted kept, left out of what a turn reads, and cleared once it fits.
// Against the local Supabase (`pnpm db:start`): `pnpm test:db`.
//
// It makes its own organisation and agent, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMPANY_STORE, type MemoryPlace } from '../src/memory';
import { supabaseMemoryStore } from '../src/recordStore';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the memory’s projection, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const agentId = randomUUID();
  const own: MemoryPlace = { agentId, slug: 'finanzas' };

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const org = await admin.from('organizations').insert({ id: orgId, slug: `memoria-${orgId.slice(0, 8)}`, name: 'Memoria' });
    if (org.error) throw org.error;
    const agent = await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas', slug: 'finanzas' });
    if (agent.error) throw agent.error;
  });

  afterAll(async () => {
    await admin?.from('organizations').delete().eq('id', orgId);
  });

  it('marks a note too long keeping the version that fitted, leaves it out of the turn, and clears it once it fits', async () => {
    const store = supabaseMemoryStore(admin);
    await store.saveMemory(orgId, COMPANY_STORE, [
      { path: 'perfil.md', content: 'Ana lleva la panadería.\n', sha: 'corto', updatedBy: 'Dirección (por Ana)' },
      { path: 'horario.md', content: 'De 7 a 14.\n', sha: 'h1', updatedBy: null },
    ]);
    await store.markTooLong(orgId, COMPANY_STORE, [
      { path: 'perfil.md', sha: 'largo', chars: 15000 },
      { path: 'radar.md', sha: 'r1', chars: 12000 },
    ]);

    expect(await store.memory(orgId, COMPANY_STORE, 'perfil.md')).toMatchObject({ content: 'Ana lleva la panadería.\n', sha: 'largo', updatedBy: 'Dirección (por Ana)', tooLong: 15000 });
    expect(await store.memory(orgId, COMPANY_STORE, 'radar.md')).toMatchObject({ content: '', sha: 'r1', tooLong: 12000 });
    expect((await store.latestMemory(orgId, COMPANY_STORE, 10)).map((f) => f.path)).toEqual(['horario.md']);
    expect(await store.tooLongMemory(orgId, COMPANY_STORE)).toEqual([
      { path: 'perfil.md', chars: 15000, older: true },
      { path: 'radar.md', chars: 12000, older: false },
    ]);
    expect((await store.memoryIndex(orgId, COMPANY_STORE)).find((r) => r.path === 'perfil.md')?.sha).toBe('largo');

    await store.saveMemory(orgId, COMPANY_STORE, [{ path: 'perfil.md', content: '# Perfil\n', sha: 'partido', updatedBy: null }]);
    expect(await store.memory(orgId, COMPANY_STORE, 'perfil.md')).toMatchObject({ content: '# Perfil\n', tooLong: null });
    expect(await store.tooLongMemory(orgId, COMPANY_STORE)).toEqual([{ path: 'radar.md', chars: 12000, older: false }]);
  });

  it("keeps an agent's own store apart", async () => {
    const store = supabaseMemoryStore(admin);
    await store.markTooLong(orgId, own, [{ path: 'radar.md', sha: 'a1', chars: 11000 }]);
    expect(await store.tooLongMemory(orgId, own)).toEqual([{ path: 'radar.md', chars: 11000, older: false }]);
    expect(await store.memory(orgId, COMPANY_STORE, 'radar.md')).toMatchObject({ sha: 'r1', tooLong: 12000 });
  });
});
