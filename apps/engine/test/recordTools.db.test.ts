// The chat hand's reads of the record's copy (recordTools.ts, supabaseRecordReader) against a real
// Postgres, skipped unless one is given. CI's `Row-level security (pgTAP)` lane runs it against its
// local Supabase (`pnpm test:db`). recordTools.test.ts drives a fake reader; this checks the real one
// keeps what that fake assumes: one level per listing, folders first, text-less files marked, lines
// found literally with their number, and another organisation's files never read.
//
// It makes its own organisations, and removes them after.

import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gitBlobSha } from '../src/memory';
import { supabaseRecordFiles, supabaseRecordReader } from '../src/recordStore';
import { supabaseQuestionStore } from '../src/recordSources';
import { recordTools } from '../src/recordTools';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !key)('the record tools, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const otherId = randomUUID();
  const text = (path: string, content: string) => ({ path, content, sha: gitBlobSha(content), size: Buffer.byteLength(content), updatedBy: null });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    const { error } = await admin.from('organizations').insert([
      { id: orgId, slug: `t${orgId.slice(0, 8)}`, name: 'Copia' },
      { id: otherId, slug: `t${otherId.slice(0, 8)}`, name: 'Otra' },
    ]);
    if (error) throw error;
    const files = supabaseRecordFiles(admin);
    await files.saveRecordFiles(orgId, [
      text('README.md', 'La panadería.\n'),
      text('contabilidad/2026.beancount', '2026-11-01 * "GCP" "Noviembre"\n  Gastos:Nube  41,20 EUR\n2026-11-03 * "Harina" 100%\n'),
      text('contabilidad/facturas/acme.md', 'Factura de gcp_acme.\n'),
      { path: 'marca/logo.png', content: null, sha: 'b1', size: 20480, updatedBy: null },
    ]);
    await files.saveRecordFiles(otherId, [text('contabilidad/2026.beancount', '2026-11-01 * "GCP" del taller\n'), text('secreto.md', 'de otra\n')]);
  });

  afterAll(async () => {
    if (admin) await admin.from('organizations').delete().in('id', [orgId, otherId]);
  });

  it('lists one level of a folder, folders first, with what they hold', async () => {
    const reader = supabaseRecordReader(admin);
    const root = await reader.listFolder(orgId, '', 100);
    expect(root.map((e) => [e.name, e.folder, e.files, e.size, e.hasText])).toEqual([
      ['contabilidad', true, 2, 104, true],
      ['marca', true, 1, 20480, false],
      ['README.md', false, 1, 15, true],
    ]);
    expect((await reader.listFolder(orgId, 'contabilidad/', 100)).map((e) => e.name)).toEqual(['facturas', '2026.beancount']);
    expect(await reader.listFolder(orgId, '', 1)).toHaveLength(1);
    expect((await reader.listFolder(otherId, '', 100)).map((e) => e.name)).toEqual(['contabilidad', 'secreto.md']);
  });

  it("reads a file of its own organisation only, and a binary without text", async () => {
    const reader = supabaseRecordReader(admin);
    expect(await reader.readFile(orgId, 'contabilidad/2026.beancount')).toMatchObject({ content: expect.stringContaining('Gastos:Nube'), size: 83 });
    expect(await reader.readFile(orgId, 'marca/logo.png')).toMatchObject({ content: null, size: 20480 });
    expect(await reader.readFile(orgId, 'secreto.md')).toBeNull();
  });

  it('finds lines literally, in any case, with their number, never in another organisation', async () => {
    const reader = supabaseRecordReader(admin);
    expect(await reader.search(orgId, 'gcp', '', 10)).toEqual([
      { path: 'contabilidad/2026.beancount', lineNo: 1, line: '2026-11-01 * "GCP" "Noviembre"' },
      { path: 'contabilidad/facturas/acme.md', lineNo: 1, line: 'Factura de gcp_acme.' },
    ]);
    expect(await reader.search(orgId, 'gcp', 'contabilidad/facturas/', 10)).toHaveLength(1);
    expect(await reader.search(orgId, '100%', '', 10)).toEqual([{ path: 'contabilidad/2026.beancount', lineNo: 3, line: '2026-11-03 * "Harina" 100%' }]);
    expect(await reader.search(orgId, 'g_p', '', 10)).toEqual([]);
    expect(await reader.search(orgId, 'taller', '', 10)).toEqual([]);
  });

  it('says which paths are files of its own organisation, never of another', async () => {
    const reader = supabaseRecordReader(admin);
    expect((await reader.existing(orgId, ['README.md', 'contabilidad', 'secreto.md', 'marca/logo.png', 'no.md'])).sort()).toEqual(['README.md', 'marca/logo.png']);
    expect(await reader.existing(orgId, [])).toEqual([]);
    expect(await reader.existing(otherId, ['secreto.md', 'README.md'])).toEqual(['secreto.md']);
  });

  it("keeps an answer's sources once per reply, and refuses an agent of another organisation", async () => {
    const agentId = randomUUID();
    const threadId = randomUUID();
    const [asked, reply] = [randomUUID(), randomUUID()];
    const ok = (r: { error: unknown }) => {
      if (r.error) throw r.error;
    };
    ok(await admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Dirección', slug: 'direccion', ghost: 'base', department: 'direccion', member_default: 'talk' }));
    ok(await admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, title: 'Dirección' }));
    ok(
      await admin.from('messages').insert([
        { id: asked, thread_id: threadId, org_id: orgId, author_kind: 'person', author_name: 'Ana', parts: [{ type: 'text', text: '¿Cuánto gastamos en nube?' }] },
        { id: reply, thread_id: threadId, org_id: orgId, author_kind: 'agent', author_agent: agentId, author_name: 'Dirección', parts: [] },
      ]),
    );
    const store = supabaseQuestionStore(admin);
    const q = { orgId, agentId, replyId: reply, askedId: asked, askedBy: null, sources: ['contabilidad/2026.beancount'], missing: null };
    await store.record(q);
    await store.record({ ...q, missing: 'El IVA' });
    const { data } = await admin.from('record_questions').select('asked_id, sources, missing').eq('reply_id', reply);
    expect(data).toEqual([{ asked_id: asked, sources: ['contabilidad/2026.beancount'], missing: 'El IVA' }]);
    await expect(store.record({ ...q, orgId: otherId })).rejects.toMatchObject({ code: '23503' });
  });

  it('serves the tools end to end', async () => {
    const t = recordTools(supabaseRecordReader(admin), { orgId, deep: false });
    expect((await t.run('buscar_en_registro', { texto: 'nube' })).content).toContain('contabilidad/2026.beancount:2:');
    expect((await t.run('leer_registro', { ruta: 'contabilidad/2026.beancount', desde: 2, hasta: 2 })).content).toContain('líneas 2–2 de 3:\n  Gastos:Nube  41,20 EUR');
    expect((await t.run('leer_registro', { ruta: 'secreto.md' })).content).toContain('No existe');
  });
});
