import type { WidgetSettings } from '@ghostaff/shared';
import { readWidgetSettings } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { ChatStore, Level } from '../src/chat';
import { gitBlobSha } from '../src/memory';
import { changeWidgets, PHOTO_VIEW, photoTools, ProposalRefusal } from '../src/photo';
import type { RecordChange, RecordRepo } from '../src/recordSync';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';

// People change how an agent's widgets look and their order (docs/plans/ongoing/widget-look.md).

const PHOTO = 'agentes/redes/foto.yaml';
const SETTINGS = 'agentes/redes/foto-ajustes.yaml';
const FILE = 'bloques:\n  - { tipo: cifra, titulo: Seguidores, valor: 4120 }\n  - { tipo: serie, titulo: Alcance, puntos: [[a, 1], [b, 2]] }\n';
const CTX = { orgId: 'org-1', agentId: 'a-redes', agentName: 'Redes', slug: 'redes', userId: 'u-ana' };

function record(files: Record<string, string>, opts: { moves?: number } = {}) {
  let sha = 'c0';
  let moves = opts.moves ?? 0;
  const commits: Array<{ files: RecordChange[]; message: string }> = [];
  const repo = {
    async head() {
      return { branch: 'main', sha };
    },
    async file(path: string) {
      return files[path] ?? null;
    },
    async commit(head: { sha: string }, changes: RecordChange[], message: string) {
      if (moves > 0 || head.sha !== sha) {
        moves--;
        return null;
      }
      for (const c of changes) if (c.content !== null) files[c.path] = c.content;
      commits.push({ files: changes, message });
      sha = `c${commits.length}`;
      return sha;
    },
  } as unknown as RecordRepo;
  return { repo, files, commits };
}

function deps() {
  const saved: Array<[string, WidgetSettings, string | null]> = [];
  return { saved, d: { setPhoto: async () => {}, setPhotoDay: async () => {}, setSettings: async (a: string, s: WidgetSettings, sha: string | null) => void saved.push([a, s, sha]), memberName: async () => 'Ana' } };
}

describe('changeWidgets', () => {
  it('writes only the settings file, signed, and projects it with its blob', async () => {
    const r = record({ [PHOTO]: FILE });
    const { d, saved } = deps();
    await changeWidgets(d, r.repo, CTX, { op: 'look', ref: { kind: 'figure', title: 'Seguidores' }, patch: { style: 'fill', name: 'Fans' } });
    expect(r.commits).toHaveLength(1);
    expect(r.commits[0]!.message).toBe('foto: Ana cambia «Seguidores» (Redes)');
    expect(r.commits[0]!.files.map((f) => f.path)).toEqual([SETTINGS]);
    expect(r.files[PHOTO]).toBe(FILE);
    const written = readWidgetSettings(r.files[SETTINGS]!);
    expect(written.widgets).toEqual([{ kind: 'figure', title: 'Seguidores', style: 'fill', name: 'Fans' }]);
    expect(saved).toEqual([['a-redes', written, gitBlobSha(r.files[SETTINGS]!)]]);
    // Only once, and before the commit: no sync in between mistakes it for an agent's.
  });

  it('names the widget as people see it, and says when it orders or resets', async () => {
    const r = record({ [PHOTO]: FILE });
    const { d } = deps();
    await changeWidgets(d, r.repo, CTX, { op: 'look', ref: { kind: 'figure', title: 'Seguidores' }, patch: { name: 'Fans' } });
    await changeWidgets(d, r.repo, CTX, { op: 'reset', ref: { kind: 'figure', title: 'Seguidores' } });
    await changeWidgets(d, r.repo, CTX, { op: 'order', order: [{ kind: 'series', title: 'Alcance' }] });
    expect(r.commits.map((c) => c.message)).toEqual(['foto: Ana cambia «Seguidores» (Redes)', 'foto: Ana restablece «Fans» (Redes)', 'foto: Ana ordena los widgets (Redes)']);
  });

  it('keeps the row as the file is when the record keeps moving, so the sync never writes a change that failed', async () => {
    const r = record({ [PHOTO]: FILE }, { moves: 2 });
    const { d, saved } = deps();
    await expect(changeWidgets(d, r.repo, CTX, { op: 'look', ref: { kind: 'figure', title: 'Seguidores' }, patch: { color: 'pink' } })).rejects.toThrow('ha cambiado');
    expect(saved.at(-1)).toEqual(['a-redes', { order: [], widgets: [] }, null]);
  });

  it('reads again when the record moved, and refuses in words what it cannot apply', async () => {
    const r = record({ [PHOTO]: FILE }, { moves: 1 });
    await changeWidgets(deps().d, r.repo, CTX, { op: 'order', order: [] });
    expect(r.commits).toHaveLength(1);
    await expect(changeWidgets(deps().d, record({ [PHOTO]: FILE }).repo, CTX, { op: 'look', ref: { kind: 'series', title: 'Alcance' }, patch: { chart: 'ring' } })).rejects.toThrow(ProposalRefusal);
    await expect(changeWidgets(deps().d, record({}).repo, CTX, { op: 'order', order: [] })).rejects.toThrow('ya no tiene widgets');
  });
});

describe('photo_view', () => {
  it('shows the agent what people changed, beside its photo', async () => {
    const r = record({ [PHOTO]: FILE, [SETTINGS]: 'widgets: []\n' });
    const tools = photoTools(deps().d, r.repo, { ...CTX, userId: null });
    const out = await tools.run(PHOTO_VIEW, {});
    expect(out.content).toContain('agentes/redes/foto-ajustes.yaml` (solo lo lees)');
  });
});

describe('POST /agents/:id/photo/settings', () => {
  function app() {
    const r = record({ [PHOTO]: FILE });
    const levels: Record<string, Level> = { ana: 'talk', bea: 'read' };
    const chat = {
      agent: async (id: string) => (id === CTX.agentId ? { id, orgId: CTX.orgId, name: CTX.agentName, slug: CTX.slug } : null),
      levelFor: async (_a: string, u: string) => levels[u] ?? 'none',
    } as unknown as ChatStore;
    const a = createApp({
      store: {} as never,
      vault: new MemoryVault(),
      checks: {} as never,
      userFromToken: async (t) => t,
      chat: { chat, flushMs: 0, writerFor: async () => null as never, toolsFor: async () => NO_TOOLS, photos: deps().d },
      photoRecord: async () => r.repo,
      accounts: {} as never,
      actions: {} as never,
    });
    const call = (user: string, body: unknown) =>
      a.request(`/agents/${CTX.agentId}/photo/settings`, { method: 'POST', headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { r, call };
  }
  const body = { op: 'look', ref: { kind: 'figure', title: 'Seguidores' }, patch: { color: 'pink' } };

  it('is for whoever may talk to the agent, and nobody else', async () => {
    const { r, call } = app();
    for (const user of ['bea', 'carla']) expect((await call(user, body)).status, user).toBe(403);
    expect(r.commits).toEqual([]);
    expect((await call('ana', body)).status).toBe(200);
    expect(r.commits).toHaveLength(1);
  });

  it('refuses a change it cannot read, and says in words one it cannot apply', async () => {
    const { call } = app();
    for (const bad of [{ ...body, op: 'drop' }, { ...body, patch: { color: 'orange' } }, { ...body, ref: { kind: 'x', title: 'Seguidores' } }]) expect((await call('ana', bad)).status).toBe(400);
    const refused = await call('ana', { ...body, patch: { chart: 'ring' } });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: 'photo_changed', message: expect.stringMatching(/sus datos no dan/) });
  });
});
