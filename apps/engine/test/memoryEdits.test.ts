import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { ChatAgent, ChatStore, Level } from '../src/chat';
import type { Membership } from '../src/connections';
import { forgejoRepo } from '../src/forgejo';
import { COMPANY_STORE, gitBlobSha, type MemoryDeps, type MemoryPlace } from '../src/memory';
import { editMemory, MemoryEditRefusal, memoryHistory, memoryVersion, signatureOf } from '../src/memoryEdits';
import { githubRepo } from '../src/recordSync';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';
import { fakeRepo, fakeStore, row } from './fakeMemory';

// Correcting, forgetting and restoring a memory file from the app, and its history (agent-memory.md).

const ORG = '10000000-0000-0000-0000-000000000001';
const FINANZAS = '30000000-0000-0000-0000-000000000001';
const own: MemoryPlace = { agentId: FINANZAS, slug: 'finanzas' };
const GESTORIA = 'Gestoría López\n';

function setup(files: Record<string, string> = { 'memoria/empresa/proveedores/gestoria.md': GESTORIA }) {
  const r = fakeRepo(files);
  const store = fakeStore([row('proveedores/gestoria.md', GESTORIA)]);
  const deps: MemoryDeps = { store, repoFor: async () => r.repo, memberName: async () => 'Ana' };
  const ctx = { orgId: ORG, place: COMPANY_STORE, userId: 'ana' };
  return { r, store, deps, ctx };
}

describe('editMemory', () => {
  it('corrects a file as one commit signed by the person, then its file in the copy', async () => {
    const { r, store, deps, ctx } = setup();
    const out = await editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'Gestoría López, desde 2024', base: gitBlobSha(GESTORIA) });
    expect(out).toEqual({ sha: gitBlobSha('Gestoría López, desde 2024\n') });
    expect(r.state.commits.map((c) => c.message)).toEqual(['memoria: corregido proveedores/gestoria.md (Ana)']);
    expect(r.state.files['memoria/empresa/proveedores/gestoria.md']).toBe('Gestoría López, desde 2024\n');
    expect(store.rows.get('proveedores/gestoria.md')).toMatchObject({ content: 'Gestoría López, desde 2024\n', updatedBy: 'Ana' });
  });

  it('forgets a file from the head and the copy, and brings it back', async () => {
    const { r, store, deps, ctx } = setup();
    expect(await editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: null, base: gitBlobSha(GESTORIA) })).toEqual({ sha: null });
    expect(r.state.files['memoria/empresa/proveedores/gestoria.md']).toBeUndefined();
    expect(r.state.commits[0]!.files).toEqual([{ path: 'memoria/empresa/proveedores/gestoria.md', content: null }]);
    expect(store.rows.has('proveedores/gestoria.md')).toBe(false);
    // «Deshacer»: written back from no file at all.
    await editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: GESTORIA, base: null });
    expect(r.state.commits.map((c) => c.message)).toEqual(['memoria: olvidado proveedores/gestoria.md (Ana)', 'memoria: recuperado proveedores/gestoria.md (Ana)']);
    expect(store.rows.get('proveedores/gestoria.md')?.content).toBe(GESTORIA);
  });

  it('writes an agent’s store in its own folder', async () => {
    const { r, store, deps } = setup({ 'memoria/agentes/finanzas/informe.md': 'Los viernes\n' });
    await editMemory(deps, r.repo, { orgId: ORG, place: own, userId: 'ana' }, { path: 'informe.md', content: 'Los viernes, en tres líneas', base: gitBlobSha('Los viernes\n') });
    expect(r.state.files['memoria/agentes/finanzas/informe.md']).toBe('Los viernes, en tres líneas\n');
    expect(r.state.commits[0]!.message).toBe('memoria: corregido agentes/finanzas/informe.md (Ana)');
    expect(store.place(own).get('informe.md')?.content).toBe('Los viernes, en tres líneas\n');
  });

  it('refuses when the file changed since the person read it, and writes nothing', async () => {
    const { r, deps, ctx } = setup();
    const stale = editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'x', base: gitBlobSha('otra cosa\n') });
    await expect(stale).rejects.toMatchObject({ status: 409, code: 'changed' });
    // Bringing back a file that is there again is a change too.
    await expect(editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'x', base: null })).rejects.toMatchObject({ code: 'changed' });
    expect(r.state.commits).toEqual([]);
  });

  it('tries once more when the record moved under the commit', async () => {
    const { r, deps, ctx } = setup();
    r.state.moveOnce = true;
    await editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'y', base: gitBlobSha(GESTORIA) });
    expect(r.state.files['memoria/empresa/proveedores/gestoria.md']).toBe('y\n');
  });

  it('refuses a path outside the store, an empty or too long text and a full store', async () => {
    const { r, deps, ctx } = setup();
    const base = gitBlobSha(GESTORIA);
    for (const path of ['../AGENTS.md', 'a/../b.md', '.git/x.md', 'notas.txt', 42]) {
      await expect(editMemory(deps, r.repo, ctx, { path, content: 'x', base }), String(path)).rejects.toBeInstanceOf(MemoryEditRefusal);
    }
    await expect(editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: '  \n', base })).rejects.toThrow('olvídalo');
    await expect(editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'x'.repeat(10240), base })).rejects.toMatchObject({ code: 'too_long' });
    await expect(editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'x', base: 'nope' })).rejects.toMatchObject({ code: 'bad_request' });
    const full = { ...deps, store: fakeStore(Array.from({ length: 1000 }, (_, i) => row(`n/${i}.md`, `${i}\n`))) };
    await expect(editMemory(full, r.repo, ctx, { path: 'nuevo.md', content: 'x', base: null })).rejects.toMatchObject({ code: 'store_full' });
    expect(r.state.commits).toEqual([]);
  });
});

describe('a file’s history', () => {
  it('lists the commits that touched it, the latest first, signed as their message says', async () => {
    const { r, deps, ctx } = setup();
    await editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'v2', base: gitBlobSha(GESTORIA) });
    await editMemory(deps, r.repo, ctx, { path: 'proveedores/gestoria.md', content: 'v3', base: gitBlobSha('v2\n') });
    const versions = await memoryHistory(r.repo, COMPANY_STORE, 'proveedores/gestoria.md');
    expect(versions.map((v) => v.by)).toEqual(['Ana', 'Ana']);
    expect(versions[0]!.commit).toBe(r.state.commits[1]!.sha);
    // An older version, to bring back with editMemory.
    expect(await memoryVersion(r.repo, COMPANY_STORE, 'proveedores/gestoria.md', versions[1]!.commit)).toEqual({ content: 'v2\n' });
    await expect(memoryVersion(r.repo, COMPANY_STORE, 'proveedores/gestoria.md', 'HEAD~1')).rejects.toMatchObject({ code: 'bad_request' });
    await expect(memoryHistory(r.repo, COMPANY_STORE, '../AGENTS.md')).rejects.toBeInstanceOf(MemoryEditRefusal);
  });

  it('reads who signed a memory commit, parentheses and all', () => {
    expect(signatureOf('memoria: nuevo proveedores/gestoria.md (Secretaría (por Ana))')).toBe('Secretaría (por Ana)');
    expect(signatureOf('memoria: corregido a.md (Ana)\n\ncuerpo')).toBe('Ana');
    expect(signatureOf('Finanzas: cierre de noviembre')).toBeNull();
    expect(signatureOf('memoria: algo raro)')).toBeNull();
  });

  it('asks Forgejo and GitHub for the commits on one path from one ref', async () => {
    const urls: string[] = [];
    const answer = [{ sha: 'c2', commit: { message: 'memoria: corregido a.md (Ana)', author: { name: 'ghostaff', date: '2026-12-09T10:00:00Z' } } }];
    const f = (async (input: string | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as typeof fetch;
    const forgejo = forgejoRepo({ url: 'http://10.0.0.5:3000', adminToken: 't', owner: 'records' } as never, 'records/org-1', f);
    expect(await forgejo.history('memoria/empresa/a b.md', 'head1', 30)).toEqual([{ sha: 'c2', message: 'memoria: corregido a.md (Ana)', author: 'ghostaff', date: '2026-12-09T10:00:00Z' }]);
    expect(urls[0]).toBe('http://10.0.0.5:3000/api/v1/repos/records/org-1/commits?sha=head1&path=memoria%2Fempresa%2Fa%20b.md&limit=30&stat=false&verification=false&files=false');
    await githubRepo('acme/registro', 't', f).history('memoria/empresa/a.md', 'head1', 30);
    expect(urls[1]).toBe('https://api.github.com/repos/acme/registro/commits?sha=head1&path=memoria%2Fempresa%2Fa.md&per_page=30');
  });
});

describe('the memory routes', () => {
  const agent: ChatAgent = { id: FINANZAS, orgId: ORG, name: 'Finanzas', slug: 'finanzas', ghost: 'finanzas' as never, department: 'finanzas' };

  function app(levels: Record<string, Level> = { ana: 'talk', bea: 'read', carla: 'none' }) {
    const { r, store, deps } = setup({ 'memoria/empresa/proveedores/gestoria.md': GESTORIA, 'memoria/agentes/finanzas/informe.md': 'Los viernes\n' });
    const roles: Record<string, Membership['role']> = { ana: 'owner', bea: 'member', carla: 'member' };
    const chat = {
      agent: async (id: string) => (id === FINANZAS ? agent : null),
      levelFor: async (_a: string, u: string) => levels[u] ?? 'none',
    } as unknown as ChatStore;
    const a = createApp({
      store: { membership: async (org: string, u: string) => (org === ORG && roles[u] ? { role: roles[u], displayName: u } : null) } as never,
      vault: new MemoryVault(),
      checks: {} as never,
      userFromToken: async (t) => (t.startsWith('token-') ? t.slice(6) : null),
      chat: { chat, flushMs: 0, writerFor: async () => null as never, toolsFor: async () => NO_TOOLS, memory: deps },
      accounts: {} as never,
      actions: {} as never,
    });
    const call = (user: string, method: string, path: string, body?: unknown) =>
      a.request(path, { method, headers: { Authorization: `Bearer token-${user}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { r, store, call };
  }

  it('lets an owner correct and forget Empresa and an agent’s store', async () => {
    const { r, call } = app();
    const fixed = await call('ana', 'POST', `/orgs/${ORG}/memory/edit`, { path: 'proveedores/gestoria.md', content: 'Gestoría Pérez', base: gitBlobSha(GESTORIA) });
    expect(fixed.status).toBe(200);
    expect(await fixed.json()).toEqual({ sha: gitBlobSha('Gestoría Pérez\n') });
    const forgot = await call('ana', 'POST', `/agents/${FINANZAS}/memory/edit`, { path: 'informe.md', content: null, base: gitBlobSha('Los viernes\n') });
    expect(await forgot.json()).toEqual({ sha: null });
    expect(r.state.files).toEqual({ 'memoria/empresa/proveedores/gestoria.md': 'Gestoría Pérez\n' });
  });

  it('refuses a member who isn’t an owner, and says when the file changed', async () => {
    const { r, call } = app();
    const member = await call('bea', 'POST', `/orgs/${ORG}/memory/edit`, { path: 'proveedores/gestoria.md', content: 'x', base: gitBlobSha(GESTORIA) });
    expect(member.status).toBe(403);
    expect((await call('bea', 'POST', `/agents/${FINANZAS}/memory/edit`, { path: 'informe.md', content: null, base: gitBlobSha('Los viernes\n') })).status).toBe(403);
    const stale = await call('ana', 'POST', `/orgs/${ORG}/memory/edit`, { path: 'proveedores/gestoria.md', content: 'x', base: gitBlobSha('antes\n') });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: 'changed' });
    // A body without `content` is not «Olvidar».
    expect((await call('ana', 'POST', `/orgs/${ORG}/memory/edit`, { path: 'proveedores/gestoria.md', base: gitBlobSha(GESTORIA) })).status).toBe(400);
    expect(r.state.commits).toEqual([]);
  });

  it('shows the history to whoever may see the store, and to nobody else', async () => {
    const { call } = app();
    await call('ana', 'POST', `/orgs/${ORG}/memory/edit`, { path: 'proveedores/gestoria.md', content: 'v2', base: gitBlobSha(GESTORIA) });
    const seen = await call('bea', 'GET', `/orgs/${ORG}/memory/history?path=${encodeURIComponent('proveedores/gestoria.md')}`);
    const { versions } = (await seen.json()) as { versions: Array<{ commit: string; by: string }> };
    expect(versions).toEqual([{ commit: expect.any(String), at: expect.any(String), by: 'Ana' }]);
    const version = await call('bea', 'GET', `/orgs/${ORG}/memory/version?path=proveedores%2Fgestoria.md&commit=${versions[0]!.commit}`);
    expect(await version.json()).toEqual({ content: 'v2\n' });
    expect((await call('dani', 'GET', `/orgs/${ORG}/memory/history?path=proveedores%2Fgestoria.md`)).status).toBe(403);
    // Someone who may not see the agent: as if it didn't exist.
    expect((await call('carla', 'GET', `/agents/${FINANZAS}/memory/history?path=informe.md`)).status).toBe(404);
    expect((await call('bea', 'GET', `/agents/${FINANZAS}/memory/history?path=informe.md`)).status).toBe(200);
  });
});
