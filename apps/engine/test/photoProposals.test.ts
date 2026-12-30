import { describe, expect, it } from 'vitest';
import { answerPhotoProposal, movePhotoBlock, PHOTO_WRITE, photoTools, ProposalRefusal } from '../src/photo';
import { createApp } from '../src/app';
import type { ChatStore, Level } from '../src/chat';
import { NO_TOOLS } from '../src/tools';
import { MemoryVault } from '../src/vault';
import type { PhotoRow, RecordChange, RecordRepo } from '../src/recordSync';

// A block an agent proposes for its photo, and a person's answer to it (docs/plans/ongoing/agent-photo.md, PR 3).

const PATH = 'agentes/redes/foto.yaml';
const PROPOSING = 'bloques:\n  - { tipo: cifra, titulo: Seguidores, valor: 4120 }\npropuesta:\n  motivo: Para ver los reels.\n  bloque: { tipo: cifra, titulo: Alcance, valor: 1800 }\n';
const CTX = { orgId: 'org-1', agentId: 'a-redes', agentName: 'Redes', slug: 'redes', userId: 'u-ana' };

/** A record of one branch: each commit on the head it read, or refused once when `moves` says the record moved. */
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
  const set: PhotoRow[] = [];
  return { set, deps: { setPhoto: async (p: PhotoRow) => void set.push(p), setPhotoDay: async () => {}, setSettings: async () => {}, memberName: async () => 'Ana' } };
}

describe('answerPhotoProposal', () => {
  it('«Añadir» moves the block into the photo, signed by who answered, and projects it at once', async () => {
    const r = record({ [PATH]: PROPOSING });
    const d = deps();
    await answerPhotoProposal(d.deps, r.repo, CTX, 'Alcance', 'add');
    expect(r.commits[0]!.message).toBe('foto: Ana añade «Alcance» (Redes)');
    expect(d.set[0]).toMatchObject({ agentId: 'a-redes', proposal: null });
    expect(d.set[0]!.blocks.map((b) => (b.kind === 'figure' ? b.title : b.kind))).toEqual(['Seguidores', 'Alcance']);
  });

  it('«Ahora no» leaves the photo as it was and remembers the title', async () => {
    const r = record({ [PATH]: PROPOSING });
    const d = deps();
    await answerPhotoProposal(d.deps, r.repo, CTX, 'Alcance', 'decline');
    expect(r.commits[0]!.message).toBe('foto: Ana descarta «Alcance» (Redes)');
    expect(d.set[0]!.blocks).toHaveLength(1);
    expect(r.files[PATH]).toMatch(/descartadas:\n {2}- Alcance/);
  });

  it('refuses, in words for the person, an answer to a proposal that changed, and writes nothing', async () => {
    const r = record({ [PATH]: PROPOSING });
    await expect(answerPhotoProposal(deps().deps, r.repo, CTX, 'Otra cosa', 'add')).rejects.toThrow(ProposalRefusal);
    await expect(answerPhotoProposal(deps().deps, record({}).repo, CTX, 'Alcance', 'add')).rejects.toThrow(/ya no tiene foto/);
    expect(r.commits).toEqual([]);
  });

  it('reads again when the record moved under it', async () => {
    const r = record({ [PATH]: PROPOSING }, { moves: 1 });
    await answerPhotoProposal(deps().deps, r.repo, CTX, 'Alcance', 'add');
    expect(r.commits).toHaveLength(1);
  });
});

describe('photo_write with a proposal', () => {
  const tools = (files: Record<string, string>) => {
    const r = record(files);
    const d = deps();
    return { r, d, t: photoTools(d.deps, r.repo, CTX) };
  };

  it('saves a first photo that is only a proposal, and says the people see it', async () => {
    const { d, t } = tools({});
    const out = await t.run(PHOTO_WRITE, { yaml: 'bloques: []\npropuesta:\n  bloque: { tipo: cifra, titulo: Alcance, valor: 1800 }\n' });
    expect(out.isError).toBe(false);
    expect(out.content).toMatch(/propuesta «Alcance»/);
    expect(d.set[0]).toMatchObject({ blocks: [], proposal: { title: 'Alcance' } });
  });

  it('refuses a proposal it can’t draw, or one already turned down, naming why', async () => {
    const { t } = tools({});
    const bad = await t.run(PHOTO_WRITE, { yaml: 'bloques: []\npropuesta: { bloque: { tipo: embudo } }\n' });
    expect(bad).toMatchObject({ isError: true, content: expect.stringMatching(/la propuesta: tipo «embudo»/) });
    const again = await t.run(PHOTO_WRITE, { yaml: 'bloques: [{ tipo: cifra, titulo: A, valor: 1 }]\ndescartadas: [Alcance]\npropuesta: { bloque: { tipo: cifra, titulo: Alcance, valor: 1 } }\n' });
    expect(again).toMatchObject({ isError: true, content: expect.stringMatching(/descartaron/) });
  });
});

describe('movePhotoBlock', () => {
  it('puts a block away signed by who did it, projects it at once, and a reply can’t lose it', async () => {
    const r = record({ [PATH]: PROPOSING });
    const d = deps();
    await movePhotoBlock(d.deps, r.repo, CTX, { title: 'Seguidores', kind: 'figure' }, 'archive');
    expect(r.commits[0]!.message).toBe('foto: Ana archiva «Seguidores» (Redes)');
    expect(d.set[0]).toMatchObject({ blocks: [], archived: [{ kind: 'figure', title: 'Seguidores' }], proposal: { title: 'Alcance' } });
    const lost = await photoTools(d.deps, r.repo, CTX).run(PHOTO_WRITE, { yaml: 'bloques: [{ tipo: cifra, titulo: Otro, valor: 1 }]\n' });
    expect(lost).toMatchObject({ isError: true, content: expect.stringMatching(/falta «Seguidores»/) });
    expect(r.commits).toHaveLength(1);
    await movePhotoBlock(d.deps, r.repo, CTX, { title: 'Seguidores', kind: 'figure' }, 'restore');
    expect(d.set[1]).toMatchObject({ blocks: [{ title: 'Seguidores' }], archived: [] });
  });

  it('says in words that the block has gone', async () => {
    await expect(movePhotoBlock(deps().deps, record({ [PATH]: PROPOSING }).repo, CTX, { title: 'No', kind: 'figure' }, 'archive')).rejects.toThrow(ProposalRefusal);
  });
});

describe('POST /agents/:id/photo/block', () => {
  function app() {
    const r = record({ [PATH]: PROPOSING });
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
      chat: { chat, flushMs: 0, writerFor: async () => null as never, toolsFor: async () => NO_TOOLS, photos: deps().deps },
      photoRecord: async () => r.repo,
      accounts: {} as never,
      actions: {} as never,
    });
    const call = (user: string, body: unknown) =>
      a.request(`/agents/${CTX.agentId}/photo/block`, { method: 'POST', headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { r, call };
  }
  const body = { title: 'Seguidores', kind: 'figure', move: 'archive' };

  it('is for whoever may talk to the agent, and nobody else', async () => {
    const { r, call } = app();
    for (const user of ['bea', 'carla']) expect((await call(user, body)).status, user).toBe(403);
    expect(r.commits).toEqual([]);
    expect((await call('ana', body)).status).toBe(200);
    expect(r.commits).toHaveLength(1);
  });

  it('refuses a move or a kind it doesn’t know, and says in words that the block has gone', async () => {
    const { call } = app();
    for (const bad of [{ ...body, move: 'delete' }, { ...body, kind: 'constructor' }, { ...body, title: ' ' }]) expect((await call('ana', bad)).status).toBe(400);
    const gone = await call('ana', { ...body, title: 'Otro' });
    expect(gone.status).toBe(409);
    expect(await gone.json()).toMatchObject({ error: 'photo_changed', message: expect.stringMatching(/ya no está/) });
  });
});
