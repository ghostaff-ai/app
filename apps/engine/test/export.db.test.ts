// An organisation's export (export.ts, migration 20261223670000) against a real Postgres, skipped unless one is given;
// CI's database lane gives one. Against the local Supabase (`pnpm db:start`):
//
//   pnpm test:db
//
// The ZIP is opened with the system's `unzip`, as whoever gets it would. Files and the record are stood in for: that
// lane has no Storage nor record store. With both (FORGEJO_TEST_URL and a whole local Supabase) the last test is real.

import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type ExportDeps, type ExportFile, exportZip, openExport, supabaseExportStore } from '../src/export';
import { EXPORTED, LEFT_OUT, NOT_ITS } from '../src/exportTables';
import { forgejoAdmin, forgejoRepo, recordRepoName } from '../src/forgejo';
import type { RecordRepo } from '../src/recordSync';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_SERVICE_KEY;
const forgejo = process.env.FORGEJO_TEST_URL;
const forgejoToken = process.env.FORGEJO_TEST_TOKEN;

describe.skipIf(!url || !key)('an organisation’s export, on Postgres', () => {
  let admin: SupabaseClient;
  const orgId = randomUUID();
  const otherId = randomUUID();
  const agentId = randomUUID();
  const threadId = randomUUID();
  const messageId = randomUUID();
  const dirs: string[] = [];
  let owner = '';

  const must = async <T>(q: PromiseLike<{ data: T; error: unknown }>): Promise<T> => {
    const { data, error } = await q;
    if (error) throw error;
    return data;
  };
  /** Unpacks a ZIP; `unzip` itself fails on a broken one. */
  const unpack = (zip: Buffer): string => {
    const dir = mkdtempSync(join(tmpdir(), 'export-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'x.zip'), zip);
    execFileSync('unzip', ['-q', 'x.zip', '-d', 'out'], { cwd: dir });
    return join(dir, 'out');
  };
  const json = (dir: string, table: string) => JSON.parse(readFileSync(join(dir, `datos/${table}.json`), 'utf8')) as Record<string, unknown>[];

  const document = `${orgId}/${threadId}/${messageId}/Factura: marzo.pdf`;
  const lost = `${orgId}/${threadId}/${randomUUID()}.m4a`;
  const record = {
    head: async () => ({ branch: 'main', sha: 'c1' }),
    wholeTree: async () => [
      { path: 'memoria/empresa/perfil.md', sha: 'b1', size: 5 },
      { path: '../fuera.md', sha: 'b2', size: 1 },
    ],
    blobBytes: async (sha: string) => Buffer.from(sha === 'b1' ? 'Pan\n' : 'x'),
  } as unknown as RecordRepo;
  const deps = (): ExportDeps => ({
    store: {
      ...supabaseExportStore(admin),
      async *files(): AsyncIterable<ExportFile> {
        yield { bucket: 'documents', name: document };
        yield { bucket: 'run-transcripts', name: `${orgId}/${agentId}/run.jsonl.gz` };
        yield { bucket: 'voice-notes', name: lost };
      },
      openFile: async (f) => {
        if (f.name === lost) throw new Error('not there');
        return Readable.from([Buffer.from('PDF')]);
      },
    },
    recordFor: async () => record,
    recordBundle: async () => Readable.from([Buffer.from('bundle')]),
    now: () => new Date('2026-12-23T10:00:00Z'),
  });

  beforeAll(async () => {
    admin = createClient(url!, key!, { auth: { persistSession: false } });
    owner = (await admin.auth.admin.createUser({ email: `owner-${orgId}@example.test`, email_confirm: true })).data.user!.id;
    await must(admin.from('organizations').insert([
      { id: orgId, slug: `ex-${orgId.slice(0, 8)}`, name: 'Panadería' },
      { id: otherId, slug: `ex-${otherId.slice(0, 8)}`, name: 'Otra' },
    ]));
    await must(admin.from('memberships').insert({ org_id: orgId, user_id: owner, role: 'owner', display_name: 'Ana' }));
    await must(admin.from('agents').insert({ id: agentId, org_id: orgId, name: 'Caja / Bancos', ghost: 'base', department: 'finanzas' }));
    await must(admin.from('threads').insert({ id: threadId, org_id: orgId, agent_id: agentId, title: 'x' }));
    // More than two pages, some written in the same instant.
    const at = Date.parse('2026-12-01T10:00:00Z');
    await must(
      admin.from('messages').insert(
        Array.from({ length: 1203 }, (_, i) => ({
          id: i === 0 ? messageId : randomUUID(),
          org_id: orgId,
          thread_id: threadId,
          author_kind: 'person',
          author_user: owner,
          author_name: 'Ana',
          created_at: new Date(at + Math.floor(i / 7) * 1000).toISOString(),
          parts: [{ type: 'text', text: `mensaje ${i}` }, ...(i === 0 ? [{ type: 'document', path: document, name: 'Factura: marzo.pdf', mediaType: 'application/pdf', size: 3 }] : [])],
        })),
      ),
    );
    // A key of two columns, past two pages too.
    const ids = (await Promise.all([0, 1000].map((from) => must(admin.from('messages').select('id').eq('org_id', orgId).order('id').range(from, from + 999))))).flat() as { id: string }[];
    await must(admin.from('message_reactions').insert(ids.map((m) => ({ org_id: orgId, thread_id: threadId, message_id: m.id, user_id: owner, emoji: '👍' }))));
    await must(admin.from('external_parties').insert({ org_id: orgId, kind: 'person', name: '=HYPERLINK("http://x")', role: 'Gestoría "Sol"', added_by_name: 'Ana' }));
    await must(admin.from('external_parties').insert({ org_id: otherId, kind: 'person', name: 'De la otra', role: 'x', added_by_name: 'Eva' }));
    await must(admin.from('answer_keys').insert({ org_id: orgId, name: 'Reels', key_hash: 'f'.repeat(64), scope: ['decisions'] }));
  });

  afterAll(async () => {
    for (const id of [orgId, otherId]) await admin.from('organizations').delete().eq('id', id);
    if (owner) await admin.auth.admin.deleteUser(owner);
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  it('says of every table of an organisation whether it goes out, and lets no credential out', async () => {
    const tables = new Map<string, string[]>();
    const nobodys: string[] = [];
    for (const schema of ['public', 'health']) {
      const res = await fetch(`${url}/rest/v1/`, { headers: { apikey: key!, Authorization: `Bearer ${key}`, 'Accept-Profile': schema, Accept: 'application/openapi+json' } });
      const { definitions } = (await res.json()) as { definitions: Record<string, { properties: Record<string, unknown> }> };
      for (const [t, d] of Object.entries(definitions)) {
        if ('org_id' in d.properties) tables.set(t, Object.keys(d.properties));
        else if (!(t in NOT_ITS)) nobodys.push(t);
      }
    }
    expect(nobodys, 'no org_id: export it on its own, or say in NOT_ITS whose it is').toEqual([]);
    expect(tables.size).toBeGreaterThan(60);
    const said = [...Object.keys(EXPORTED), ...Object.keys(LEFT_OUT)];
    expect([...tables.keys()].filter((t) => !said.includes(t)), 'add each to EXPORTED or LEFT_OUT in src/exportTables.ts').toEqual([]);
    expect(said.filter((t) => !tables.has(t)), 'these tables are gone').toEqual([]);
    expect(new Set(said).size).toBe(said.length);
    const open = Object.entries(EXPORTED).flatMap(([t, e]) => tables.get(t)!.filter((c) => /hash|token|nonce|verifier|password|secret|_key$/.test(c) && !e.without?.includes(c)).map((c) => `${t}.${c}`));
// Names and counts, not values: which key an agent uses, tokens spent, what tells one account or one import from another.
    expect(open.sort()).toEqual([
      'agents.secrets',
      'ai_usage.cache_read_tokens',
      'ai_usage.cache_write_tokens',
      'ai_usage.input_tokens',
      'ai_usage.output_tokens',
      'connections.account_key',
      'external_parties.content_hash',
      'messages.import_key',
      'outside_avisos.aviso_key',
    ]);
    for (const [t, e] of Object.entries(EXPORTED)) for (const c of [...e.key, ...(e.without ?? [])]) expect(tables.get(t), `${t}.${c}`).toContain(c);
    // The API describes every table for it, the slowest thing asked of it: 2.7 s on CI on a good day, over 5 with Storage beside it.
  }, 20_000);

  it('has every message, file and table of the organisation, and nothing of another', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { filename, body } = await exportZip(deps(), orgId);
    expect(filename).toBe(`ex-${orgId.slice(0, 8)}-2026-12-23.zip`);
    const dir = unpack(await buffer(body));

    const messages = json(dir, 'messages');
    expect(messages).toHaveLength(1203);
    expect(new Set(messages.map((m) => m.id)).size).toBe(1203);
    const chat = readFileSync(join(dir, 'chats/Caja Bancos.md'), 'utf8');
    expect(chat.match(/mensaje \d+/g)).toHaveLength(1203);
    const pdf = `archivos/Caja Bancos/${messageId.slice(0, 8)}-Factura marzo.pdf`;
    expect(readFileSync(join(dir, pdf), 'utf8')).toBe('PDF');
    expect(chat).toContain(`(../${encodeURI(pdf)})`);

    expect(readFileSync(join(dir, 'registro/memoria/empresa/perfil.md'), 'utf8')).toBe('Pan\n');
    expect(readFileSync(join(dir, 'registro.bundle'), 'utf8')).toBe('bundle');
    // Opened in a spreadsheet, a contact's name is text and never runs.
    expect(readFileSync(join(dir, 'contactos.csv'), 'utf8')).toContain(`"'=HYPERLINK(""http://x"")","person","Gestoría ""Sol"""`);
    expect(new Set(json(dir, 'message_reactions').map((r) => r.message_id)).size).toBe(1203);
    expect(json(dir, 'organizations')).toMatchObject([{ id: orgId, name: 'Panadería' }]);
    expect(json(dir, 'answer_keys')[0]).not.toHaveProperty('key_hash');
    for (const t of Object.keys(EXPORTED)) expect(existsSync(join(dir, `datos/${EXPORTED[t]!.schema ? 'health-' : ''}${t}.json`)), t).toBe(true);

    // grep: 0 when it finds one, 1 when none, 2 when it could not look.
    const found = spawnSync('grep', ['-rlE', `${otherId}|De la otra|${'f'.repeat(64)}`, '.'], { cwd: dir, encoding: 'utf8' });
    expect([found.status, found.stdout]).toEqual([1, '']);
  });

  it('names what it could not read', async () => {
    const dir = unpack(await buffer((await exportZip(deps(), orgId)).body));
    const missing = readFileSync(join(dir, 'FALTA.txt'), 'utf8');
    expect(missing).toContain('registro/../fuera.md');
    expect(missing).toContain('.m4a');
    expect(existsSync(join(dir, '../fuera.md'))).toBe(false);
  });

  it('names a record it can’t reach, whether it says so or not', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = deps();
    refused.recordFor = async () => {
      throw new Error('the GitHub app is no longer there');
    };
    const unreached = deps();
    unreached.recordFor = async () => null;
    const { organisation } = unreached.store;
    unreached.store.organisation = async (o) => ({ ...(await organisation(o)), record_repo: 'pan/registro' });
    for (const d of [refused, unreached]) {
      const dir = unpack(await buffer((await exportZip(d, orgId)).body));
      expect(readFileSync(join(dir, 'FALTA.txt'), 'utf8')).toContain('registro/ (');
      expect(json(dir, 'messages')).toHaveLength(1203);
    }
  });

  it('breaks, rather than end short, when the database fails half way', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = deps();
    const rows = d.store.rows;
    d.store.rows = async function* (o, t, e) {
      if (t === 'trays') throw new Error('database down');
      yield* rows(o, t, e);
    };
    await expect(buffer((await exportZip(d, orgId)).body)).rejects.toThrow('database down');
  });

  it('breaks when a file breaks half way', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = deps();
    d.store.openFile = async () =>
      Readable.from(
        (async function* () {
          yield Buffer.from('PD');
          throw new Error('storage hung up');
        })(),
      );
    await expect(buffer((await exportZip(d, orgId)).body)).rejects.toThrow('storage hung up');
  });

  it('opens a link once at a time, only while whoever asked is an owner', async () => {
    const d = deps();
    const token = `gex_${'a'.repeat(64)}`;
    const { createHash } = await import('node:crypto');
    await must(admin.from('export_links').insert({ org_id: orgId, person_id: owner, token_hash: createHash('sha256').update(token).digest('hex') }));
    const tried = await Promise.allSettled([openExport(d, token), openExport(d, token)]);
    expect(tried.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected']);
    const { linkId } = (tried.find((t) => t.status === 'fulfilled') as PromiseFulfilledResult<{ linkId: string }>).value;
    await expect(openExport(d, token)).rejects.toMatchObject({ status: 409 });
    await d.store.release(linkId);
    expect((await openExport(d, token)).orgId).toBe(orgId);
    await d.store.release(linkId);
    await must(admin.from('memberships').update({ role: 'member' }).eq('org_id', orgId).eq('user_id', owner));
    await expect(openExport(d, token)).rejects.toMatchObject({ status: 404 });
    await must(admin.from('memberships').update({ role: 'owner' }).eq('org_id', orgId).eq('user_id', owner));
    await must(admin.from('export_links').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', linkId));
    await expect(openExport(d, token)).rejects.toMatchObject({ status: 404 });
    await expect(openExport(d, 'gex_nope')).rejects.toMatchObject({ status: 404 });
  });

  it.skipIf(!forgejo || !forgejoToken)('takes the files and the record from where they really are', async () => {
    const cfg = { url: forgejo!, adminToken: forgejoToken!, adminUser: 'ghostaff' };
    const repo = recordRepoName(orgId);
    const f = forgejoAdmin(cfg);
    await f.ensureOwner();
    await f.ensureRecord(repo, [{ path: 'AGENTS.md', content: 'La empresa\n' }], '#!/bin/sh\nexit 0\n');
    const up = await admin.storage.from('documents').upload(`${orgId}/${threadId}/${messageId}/pan.txt`, new TextEncoder().encode('miga'), { contentType: 'text/plain' });
    if (up.error) throw up.error;
    try {
      const { body } = await exportZip({ store: supabaseExportStore(admin), recordFor: async () => forgejoRepo(cfg, repo), recordBundle: () => f.bundle(repo) }, orgId);
      const dir = unpack(await buffer(body));
      expect(readFileSync(join(dir, `archivos/Caja Bancos/${messageId.slice(0, 8)}-pan.txt`), 'utf8')).toBe('miga');
      expect(readFileSync(join(dir, 'registro/AGENTS.md'), 'utf8')).toBe('La empresa\n');
      execFileSync('git', ['clone', '-q', 'registro.bundle', 'clon'], { cwd: dir, stdio: 'pipe' });
      expect(readFileSync(join(dir, 'clon/AGENTS.md'), 'utf8')).toBe('La empresa\n');
      expect(existsSync(join(dir, 'FALTA.txt'))).toBe(false);
    } finally {
      await admin.storage.from('documents').remove([`${orgId}/${threadId}/${messageId}/pan.txt`]);
    }
  });
});
