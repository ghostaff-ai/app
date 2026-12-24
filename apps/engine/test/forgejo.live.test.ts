// Against a real Forgejo, skipped unless one is given (CI has none):
//
//   docker run -d --name forgejo-test -p 3999:3000 -e FORGEJO__security__INSTALL_LOCK=true \
//     -e FORGEJO__security__DISABLE_GIT_HOOKS=false -e FORGEJO__database__DB_TYPE=sqlite3 \
//     codeberg.org/forgejo/forgejo:15.0.12
//   docker exec -u git forgejo-test forgejo admin user create --admin --username ghostaff \
//     --password <any> --email admin@example.test --must-change-password=false
//   FORGEJO_TEST_URL=http://localhost:3999 FORGEJO_TEST_TOKEN=$(docker exec -u git forgejo-test \
//     forgejo admin user generate-access-token --username ghostaff --scopes all --raw) \
//     pnpm --filter @ghostaff/engine exec vitest run test/forgejo.live.test.ts

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentUsername, forgejoAdmin, forgejoRepo, recordRepoName } from '../src/forgejo';
import { preReceiveHook } from '../src/recordHook';
import { gitBlobSha, memoryTools, type MemoryFile, type MemoryStore } from '../src/memory';
import { projectRecord, type RecordFile, type RecordFilesStore } from '../src/recordFiles';
import { ensureHook, pushHookUrl } from '../src/recordPush';

const url = process.env.FORGEJO_TEST_URL;
const token = process.env.FORGEJO_TEST_TOKEN;

describe.skipIf(!url || !token)('the record store, live', () => {
  it('a record, an agent that pushes what it may and not more, and a token that stops working', async () => {
    const cfg = { url: url!, adminToken: token!, adminUser: 'ghostaff' };
    const admin = forgejoAdmin(cfg);
    const repo = recordRepoName(randomUUID());
    const agentId = randomUUID();
    const user = agentUsername(agentId);
    const hook = preReceiveHook('ghostaff', [{ username: user, slug: 'finanzas', writesCompany: false }]);

    await admin.ensureOwner();
    expect(await admin.ensureRecord(repo, [{ path: 'AGENTS.md', content: 'La empresa\n' }, { path: 'memoria/empresa/.keep', content: '' }], hook)).toBe(true);
    expect(await admin.ensureRecord(repo, [], hook)).toBe(false);
    await admin.ensureAgentUser(user, repo);
    const run = randomUUID();
    const t = await admin.mintRunToken(user, run);

    // The run's clone and pushes, with the token as git would get it from the runner's helper.
    const dir = mkdtempSync(join(tmpdir(), 'record-live-'));
    try {
      const remote = admin.cloneUrl(repo).replace('://', `://${user}:${t.token}@`);
      const git = (args: string[]) =>
        execFileSync('git', ['-c', 'user.name=Finanzas', '-c', 'user.email=f@example.test', ...args], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
      git(['clone', '-q', remote, '.']);
      mkdirSync(join(dir, 'memoria', 'agentes', 'finanzas'), { recursive: true });
      writeFileSync(join(dir, 'memoria', 'agentes', 'finanzas', 'informe.md'), 'En tres líneas\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'recuerdo']);
      git(['push', '-q', 'origin', 'main']);

      writeFileSync(join(dir, 'memoria', 'empresa', 'precios.md'), 'x\n');
      git(['add', '-A']);
      git(['commit', '-qm', 'no debería']);
      expect(() => git(['push', '-q', 'origin', 'main'])).toThrow(/la cambian las personas desde Ghostaff/);
      git(['reset', '-q', '--hard', 'origin/main']);

      // Main is protected: no force push.
      git(['commit', '-q', '--amend', '-m', 'reescrito']);
      expect(() => git(['push', '-q', '--force', 'origin', 'main'])).toThrow();
      git(['reset', '-q', '--hard', 'origin/main']);

      // The sync's side: read and write through the API, refused when a file moved underneath.
      const r = forgejoRepo(cfg, repo);
      const head = await r.head();
      expect(await r.file('memoria/agentes/finanzas/informe.md', head.sha)).toBe('En tres líneas\n');
      expect(await r.commit(head, [{ path: 'memoria/agentes/finanzas/informe.md', content: 'En dos líneas\n' }], 'corregido en la app')).toBe((await r.head()).sha);
      expect(await r.commit(head, [{ path: 'memoria/agentes/finanzas/informe.md', content: 'Otra\n' }], 'tarde')).toBeNull();
      // A commit that touches other files lands over the newer head, and answers with its own sha.
      const over = await r.commit(head, [{ path: 'memoria/empresa/otra.md', content: 'x\n' }], 'encima');
      expect(over).toBe((await r.head()).sha);
      expect(await r.file('memoria/agentes/finanzas/informe.md', over!)).toBe('En dos líneas\n');

      expect(await admin.agentUsers()).toContain(user);
      await admin.revokeRunTokens(user, run);
      expect(() => git(['fetch', '-q', 'origin'])).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
  it('Secretaría files into the memory, and the sync reads it back with the same blobs', async () => {
    const cfg = { url: url!, adminToken: token!, adminUser: 'ghostaff' };
    const admin = forgejoAdmin(cfg);
    const repoName = recordRepoName(randomUUID());
    await admin.ensureOwner();
    await admin.ensureRecord(repoName, [{ path: 'AGENTS.md', content: 'La empresa\n' }, { path: 'memoria/empresa/.gitkeep', content: '' }], preReceiveHook('ghostaff', []));
    const repo = forgejoRepo(cfg, repoName);
    const rows = new Map<string, MemoryFile>();
    const store: MemoryStore = {
      memoryIndex: async () => [...rows.values()].map((r) => ({ path: r.path, sha: r.sha, updatedAt: r.updatedAt })),
      memory: async (_o, _s, p) => rows.get(p) ?? null,
      latestMemory: async () => [...rows.values()],
      searchMemory: async () => [],
      saveMemory: async (_o, _s, files) => files.forEach((f) => rows.set(f.path, { ...f, updatedAt: new Date().toISOString() })),
      forgetMemory: async (_o, _s, p) => void rows.delete(p),
    };
    const t = memoryTools({ store, repoFor: async () => repo, memberName: async () => 'Ana' }, repo, { orgId: 'o', agentName: 'Secretaría', canWrite: true, userId: 'u' });
    expect((await t.run('memory_create', { path: 'proveedores/gestoria.md', content: 'Gestoría López, desde 2024.' })).isError).toBe(false);
    expect((await t.run('memory_create', { path: 'facturas/2026/10-acme.md', content: 'Acme: 1.200 € (octubre).' })).isError).toBe(false);
    expect((await t.run('memory_str_replace', { path: 'proveedores/gestoria.md', old_str: 'desde 2024.', new_str: 'desde 2024. Contacto: Marta.' })).isError).toBe(false);

    const head = await repo.head();
    const tree = await repo.tree('memoria/empresa', head.sha);
    expect(tree.map((f) => f.path).sort()).toEqual(['.gitkeep', 'facturas/2026/10-acme.md', 'proveedores/gestoria.md']);
    // The projection's sha is the record's own, so the sync leaves Secretaría's signature alone.
    expect(tree.find((f) => f.path === 'proveedores/gestoria.md')?.sha).toBe(gitBlobSha('Gestoría López, desde 2024. Contacto: Marta.\n'));

    // The whole record into the copy, by the same blobs: Secretaría's signature stays, a binary is listed without text.
    const copy = new Map<string, RecordFile>([['memoria/empresa/proveedores/gestoria.md', { path: 'memoria/empresa/proveedores/gestoria.md', content: rows.get('proveedores/gestoria.md')!.content, sha: rows.get('proveedores/gestoria.md')!.sha, size: 0, updatedBy: 'Secretaría (por Ana)' }]]);
    let synced: string | null = null;
    const files: RecordFilesStore = {
      syncedHead: async () => synced,
      setSyncedHead: async (_o, sha) => void (synced = sha),
      recordIndex: async () => new Map([...copy].map(([p, f]) => [p, f.sha])),
      saveRecordFiles: async (_o, saved) => saved.forEach((f) => copy.set(f.path, f)),
      removeRecordFiles: async (_o, paths) => paths.forEach((p) => copy.delete(p)),
    };
    expect(await repo.commit(head, [{ path: 'marca/logo.png', content: '\u0000PNG' }], 'logo')).toBe((await repo.head()).sha);
    const now = await repo.head();
    await projectRecord(files, repo, 'o', now.sha);
    expect([...copy.keys()].sort()).toEqual(['AGENTS.md', 'marca/logo.png', 'memoria/empresa/.gitkeep', 'memoria/empresa/facturas/2026/10-acme.md', 'memoria/empresa/proveedores/gestoria.md']);
    expect(copy.get('memoria/empresa/proveedores/gestoria.md')?.updatedBy).toBe('Secretaría (por Ana)');
    expect(copy.get('marca/logo.png')).toMatchObject({ content: null, size: 4 });
    expect(copy.get('AGENTS.md')).toMatchObject({ content: 'La empresa\n', size: 11 });
    expect(synced).toBe(now.sha);
  });
  it('the push hook to the engine: made once, rewritten for a new secret, beside a hook it does not own', async () => {
    const admin = forgejoAdmin({ url: url!, adminToken: token!, adminUser: 'ghostaff' });
    const repo = recordRepoName(randomUUID());
    await admin.ensureOwner();
    await admin.ensureRecord(repo, [{ path: 'AGENTS.md', content: 'La empresa\n' }], preReceiveHook('ghostaff', []));
    const api = admin.webhooks(repo);
    const engine = 'https://engine-1.europe-west1.run.app';
    const base = `${engine}/records/push/forgejo`;
    await api.create('https://engine-2.europe-west1.run.app/records/push/forgejo?v=0', 'other');
    expect(await ensureHook(api, base, pushHookUrl(engine, 'forgejo', 's1'), 's1')).toBe('made');
    expect(await ensureHook(api, base, pushHookUrl(engine, 'forgejo', 's1'), 's1')).toBe('there');
    expect(await ensureHook(api, base, pushHookUrl(engine, 'forgejo', 's2'), 's2')).toBe('updated');
    expect((await api.list()).map((h) => h.url).sort()).toEqual([pushHookUrl(engine, 'forgejo', 's2'), 'https://engine-2.europe-west1.run.app/records/push/forgejo?v=0']);
  });
});
