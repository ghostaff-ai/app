// The record's copy (`record_files`) against a real Postgres, skipped unless one is given. CI's
// `Row-level security (pgTAP)` lane runs it against its local Supabase (`pnpm test:db`).
// recordFiles.test.ts and memory.test.ts drive fakes of these stores; this checks the table keeps
// what those fakes assume, and that the memory reads and writes through it as it did through
// `memories`: the same files, the same paths inside each store, another organisation's never read.
//
// It makes its own organisations and agent, and removes them after.

import { randomUUID } from 'node:crypto';
import { listAgentMemories, listMemories, readAgentMemory, readMemory } from '@ghostaff/shared/services';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMPANY_STORE, gitBlobSha, type MemoryPlace } from '../src/memory';
import { supabaseMemoryStore, supabaseRecordFiles } from '../src/recordStore';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the record’s copy, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const otherId = randomUUID();
  const agentId = randomUUID();
  const own: MemoryPlace = { agentId, slug: 'fin_anzas' };

  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  const text = (path: string, content: string, updatedBy: string | null = null) => ({ path, content, sha: gitBlobSha(content), size: Buffer.byteLength(content), updatedBy });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    check(
      await admin.from('organizations').insert([
        { id: orgId, slug: `r${orgId.slice(0, 8)}`, name: 'Copia' },
        { id: otherId, slug: `r${otherId.slice(0, 8)}`, name: 'Otra' },
      ]),
    );
    check(await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Finanzas', ghost: 'finanzas', department: 'finanzas', slug: 'fin_anzas' }));
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().in('id', [orgId, otherId]);
  });

  it('keeps the files the sync gives it, the head it synced, and removes what is gone', async () => {
    const files = supabaseRecordFiles(admin);
    expect(await files.syncedHead(orgId)).toBeNull();
    const many = Array.from({ length: 1005 }, (_, i) => text(`notas/${String(i).padStart(4, '0')}.md`, `nota ${i}\n`));
    for (let i = 0; i < many.length; i += 100) await files.saveRecordFiles(orgId, many.slice(i, i + 100));
    await files.saveRecordFiles(orgId, [
      text('contabilidad/2026.beancount', '2026-11-01 * "GCP"\n'),
      { path: 'marca/logo.png', content: null, sha: 'b1', size: 20480, updatedBy: null },
      { path: 'comillas "raras"/a.md', content: 'x\n', sha: 'q1', size: 2, updatedBy: null },
    ]);
    await files.saveRecordFiles(otherId, [text('contabilidad/2026.beancount', 'de otra\n')]);
    await files.setSyncedHead(orgId, 'head1');

    const index = await files.recordIndex(orgId);
    expect(index.size).toBe(1008);
    expect(index.get('marca/logo.png')).toBe('b1');
    expect(await files.syncedHead(orgId)).toBe('head1');

    await files.removeRecordFiles(orgId, ['marca/logo.png', 'comillas "raras"/a.md', ...many.slice(0, 60).map((f) => f.path)]);
    const after = await files.recordIndex(orgId);
    expect(after.size).toBe(1008 - 62);
    expect(after.has('comillas "raras"/a.md')).toBe(false);
    expect((await files.recordIndex(otherId)).get('contabilidad/2026.beancount')).toBe(gitBlobSha('de otra\n'));
  });

  it('serves the memory as `memories` did: each store its own Markdown files, by their path inside it', async () => {
    const files = supabaseRecordFiles(admin);
    const memory = supabaseMemoryStore(admin);
    await files.saveRecordFiles(orgId, [
      text('memoria/empresa/proveedores/gestoria.md', 'Gestoría López desde 2024.\n'),
      text('memoria/empresa/notas.txt', 'no es Markdown\n'),
      { path: 'memoria/empresa/plano.md', content: null, sha: 'big', size: 2_000_000, updatedBy: null },
      text('memoria/empresa/.oculto/x.md', 'oculto\n'),
      text('memoria/agentes/fin_anzas/informe.md', 'El informe, los viernes.\n'),
      text('memoria/agentes/finXanzas/no.md', 'el _ del slug no es un comodín\n'),
    ]);
    await files.saveRecordFiles(otherId, [text('memoria/empresa/taller.md', 'El taller abre a las 8.\n')]);

    // A chat agent's write: one file of its store, signed.
    await memory.saveMemory(orgId, COMPANY_STORE, [{ path: 'clientes/acme.md', content: 'Acme, desde 2025.\n', sha: gitBlobSha('Acme, desde 2025.\n'), updatedBy: 'Dirección (por Ana)' }]);

    expect((await memory.memoryIndex(orgId, COMPANY_STORE)).map((f) => f.path)).toEqual(['clientes/acme.md', 'proveedores/gestoria.md']);
    expect(await memory.memory(orgId, COMPANY_STORE, 'clientes/acme.md')).toEqual({
      path: 'clientes/acme.md',
      content: 'Acme, desde 2025.\n',
      sha: gitBlobSha('Acme, desde 2025.\n'),
      updatedAt: expect.any(String),
      updatedBy: 'Dirección (por Ana)',
    });
    expect(await memory.memory(orgId, COMPANY_STORE, 'plano.md')).toBeNull();
    expect((await memory.latestMemory(orgId, COMPANY_STORE, 10)).map((f) => f.path)).toEqual(['clientes/acme.md', 'proveedores/gestoria.md']);
    expect((await memory.searchMemory(orgId, COMPANY_STORE, ['GESTORÍA', 'lópez'], 10)).map((f) => f.path)).toEqual(['proveedores/gestoria.md']);
    expect(await memory.searchMemory(orgId, COMPANY_STORE, ['taller'], 10)).toEqual([]);

    expect((await memory.memoryIndex(orgId, own)).map((f) => f.path)).toEqual(['informe.md']);
    expect((await memory.searchMemory(orgId, own, ['viernes'], 10)).map((f) => f.path)).toEqual(['informe.md']);
    expect(await memory.memoryIndex(otherId, own)).toEqual([]);

    // The app's reads (with the service role here; who may read is pgTAP's, record_files.test.sql).
    expect((await listMemories(admin, orgId)).map((n) => n.path)).toEqual(['clientes/acme.md', 'proveedores/gestoria.md']);
    expect(await readMemory(admin, orgId, 'clientes/acme.md')).toEqual({
      path: 'clientes/acme.md',
      content: 'Acme, desde 2025.\n',
      sha: gitBlobSha('Acme, desde 2025.\n'),
      updatedAt: expect.any(String),
      updatedBy: 'Dirección (por Ana)',
    });
    expect((await listAgentMemories(admin, agentId)).map((n) => n.path)).toEqual(['informe.md']);
    expect((await readAgentMemory(admin, agentId, 'informe.md'))?.content).toBe('El informe, los viernes.\n');
    expect(await listAgentMemories(admin, randomUUID())).toEqual([]);

    // App builds from before read the same through the view `memories`.
    const old = check(await admin.from('memories').select('store, agent_id, path').eq('org_id', orgId).order('path')) as Array<{ store: string; agent_id: string | null; path: string }>;
    expect(old).toEqual([
      { store: 'empresa', agent_id: null, path: 'clientes/acme.md' },
      { store: 'agente', agent_id: agentId, path: 'informe.md' },
      { store: 'empresa', agent_id: null, path: 'proveedores/gestoria.md' },
    ]);

    // An owner's «Olvidar» (memoryEdits.ts): that file out of its store's copy, nothing else.
    await memory.forgetMemory(orgId, own, 'informe.md');
    expect(await memory.memoryIndex(orgId, own)).toEqual([]);
    expect((await memory.memoryIndex(orgId, COMPANY_STORE)).map((f) => f.path)).toEqual(['clientes/acme.md', 'proveedores/gestoria.md']);
    expect((await memory.memoryIndex(otherId, COMPANY_STORE)).map((f) => f.path)).toEqual(['taller.md']);
  });
});
