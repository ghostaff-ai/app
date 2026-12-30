import { describe, expect, it } from 'vitest';
import { PHOTO_DAY_VIEW, PHOTO_DAY_WRITE, PHOTO_VIEW, PHOTO_WRITE, photoLines, photoTools } from '../src/photo';
import type { PhotoDayRow, PhotoRow, RecordRepo } from '../src/recordSync';

// A chat agent's photo tools (docs/plans/ongoing/agent-photo.md, PR 2).

const GOOD = 'actualizado: 2026-11-28T09:00:00Z\nbloques:\n  - { tipo: cifra, titulo: Activos, valor: 1284 }\n';

function repo(files: Record<string, string> = {}, opts: { moves?: number } = {}) {
  const commits: Array<{ message: string; files: Array<{ path: string; content: string | null }> }> = [];
  let moves = opts.moves ?? 0;
  const r = {
    async head() {
      return { branch: 'main', sha: `head${commits.length}` };
    },
    async file(path: string) {
      return files[path] ?? null;
    },
    async commit(_head: unknown, changed: Array<{ path: string; content: string | null }>, message: string) {
      if (moves-- > 0) return null;
      commits.push({ message, files: changed });
      for (const f of changed) if (f.content !== null) files[f.path] = f.content;
      return `c${commits.length}`;
    },
  } as unknown as RecordRepo;
  return { r, commits };
}

function deps() {
  const set: PhotoRow[] = [];
  const days: PhotoDayRow[] = [];
  return { set, days, d: { setPhoto: async (p: PhotoRow) => void set.push(p), setPhotoDay: async (d: PhotoDayRow) => void days.push(d), setSettings: async () => {}, memberName: async () => 'Ana', now: () => new Date('2026-11-28T10:00:00Z') } };
}

const ctx = { orgId: 'org-1', agentId: 'a-cuentas', agentName: 'Cuentas', slug: 'cuentas', userId: 'u-ana' };

describe('a panel per day', () => {
  it('is kept in its own file, shown at once, and read back', async () => {
    const { days, d } = deps();
    const { r, commits } = repo();
    const t = photoTools(d, r, ctx);
    expect(await t.run(PHOTO_DAY_WRITE, { day: '2026-11-27', yaml: GOOD })).toMatchObject({ isError: false, content: expect.stringContaining('Guardado el panel del 2026-11-27') });
    expect(commits[0]!.files[0]!.path).toBe('agentes/cuentas/dias/2026-11-27.yaml');
    expect(days).toMatchObject([{ agentId: 'a-cuentas', day: '2026-11-27', blocks: [{ title: 'Activos' }] }]);
    expect((await t.run(PHOTO_DAY_VIEW, { day: '2026-11-27' })).content).toContain('titulo: Activos');
    expect((await t.run(PHOTO_DAY_VIEW, { day: '2026-11-26' })).content).toContain('No tienes panel');
    // The same again leaves no empty commit behind.
    await t.run(PHOTO_DAY_WRITE, { day: '2026-11-27', yaml: GOOD });
    expect(commits).toHaveLength(1);
  });

  it.each([
    [{ day: '2026-11-31', yaml: GOOD }, 'fecha'],
    [{ yaml: GOOD }, 'fecha'],
    [{ day: '2026-12-05', yaml: GOOD }, 'aún no ha llegado'],
    [{ day: '2026-11-27', yaml: 'bloques: []' }, 'ningún bloque'],
    [{ day: '2026-11-27', yaml: 'bloques: [{ tipo: cifra }]' }, 'bloque 1'],
  ])('refuses %j and keeps nothing', async (input, why) => {
    const { days, d } = deps();
    const { r, commits } = repo();
    expect(await photoTools(d, r, ctx).run(PHOTO_DAY_WRITE, input)).toMatchObject({ isError: true, content: expect.stringContaining(why) });
    expect([...days, ...commits]).toEqual([]);
  });
});

describe('photoTools', () => {
  it('reads the photo, or says there is none yet', async () => {
    const empty = photoTools(deps().d, repo().r, ctx);
    expect((await empty.run(PHOTO_VIEW, {})).content).toContain('Aún no tienes foto');
    const kept = photoTools(deps().d, repo({ 'agentes/cuentas/foto.yaml': GOOD }).r, ctx);
    expect((await kept.run(PHOTO_VIEW, {})).content).toContain('titulo: Activos');
    expect((await kept.run(PHOTO_VIEW, {})).content).not.toContain('Ghostaff no');
  });

  it('says under the photo what Ghostaff can’t draw of it: a block by its place, the proposal by its reason', async () => {
    const motivo = 'm'.repeat(201);
    const file = `${GOOD}  - { tipo: cifra, titulo: Sin valor }\npropuesta:\n  motivo: ${motivo}\n  bloque: { tipo: cifra, titulo: Otra, valor: 1 }\n`;
    const out = (await photoTools(deps().d, repo({ 'agentes/cuentas/foto.yaml': file }).r, ctx).run(PHOTO_VIEW, {})).content;
    expect(out).toContain('- el bloque 2: valor debe ser un número');
    expect(out).toContain('- la propuesta: motivo pasa de 200 caracteres');
    const broken = (await photoTools(deps().d, repo({ 'agentes/cuentas/foto.yaml': 'bloques: 3\n' }).r, ctx).run(PHOTO_VIEW, {})).content;
    expect(broken).toContain('Ghostaff no puede leer este fichero: falta la lista bloques.');
  });

  it('commits a good photo signed for whom it works, and shows it at once', async () => {
    const { r, commits } = repo();
    const { d, set } = deps();
    const out = await photoTools(d, r, ctx).run(PHOTO_WRITE, { yaml: GOOD });
    expect(out).toEqual({ content: 'Guardada: 1 bloque. Ya se ve en tu ficha.', isError: false });
    expect(commits).toEqual([{ message: 'foto: agentes/cuentas/foto.yaml (Cuentas (por Ana))', files: [{ path: 'agentes/cuentas/foto.yaml', content: GOOD }] }]);
    expect(set[0]).toMatchObject({ orgId: 'org-1', agentId: 'a-cuentas', skipped: [], updatedAt: '2026-11-28T09:00:00.000Z' });
    expect(set[0]!.blocks).toHaveLength(1);
  });

  it('saves nothing when a block is wrong, and says which and why', async () => {
    const { r, commits } = repo();
    const { d, set } = deps();
    const out = await photoTools(d, r, ctx).run(PHOTO_WRITE, { yaml: `${GOOD}  - { tipo: grafico3d }\n` });
    expect(out.isError).toBe(true);
    expect(out.content).toMatch(/el bloque 2: tipo «grafico3d» no existe/);
    expect(commits).toEqual([]);
    expect(set).toEqual([]);
  });

  it('names a refused proposal by its reason, not as a block', async () => {
    const { r, commits } = repo();
    const { d } = deps();
    const motivo = 'x'.repeat(201);
    const out = await photoTools(d, r, ctx).run(PHOTO_WRITE, {
      yaml: `${GOOD}propuesta:\n  motivo: ${motivo}\n  bloque: { tipo: cifra, titulo: Nuevos, valor: 3 }\n`,
    });
    expect(out.isError).toBe(true);
    expect(out.content).toMatch(/^No la guardo, la propuesta: /);
    expect(out.content).not.toMatch(/el bloque 0/);
    expect(commits).toEqual([]);
  });

  it('refuses a file it cannot read, or one with no blocks', async () => {
    const t = photoTools(deps().d, repo().r, ctx);
    expect((await t.run(PHOTO_WRITE, { yaml: 'bloques: [' })).content).toMatch(/YAML/);
    expect((await t.run(PHOTO_WRITE, { yaml: 'bloques: []' })).content).toMatch(/ningún bloque/);
    expect((await t.run(PHOTO_WRITE, {})).content).toMatch(/Falta `yaml`/);
  });

  it('tries once more when the record moved meanwhile', async () => {
    const { r, commits } = repo({}, { moves: 1 });
    expect((await photoTools(deps().d, r, ctx).run(PHOTO_WRITE, { yaml: GOOD })).isError).toBe(false);
    expect(commits).toHaveLength(1);
  });

  it('changes nothing outside Ghostaff, so asks for no approval', () => {
    const t = photoTools(deps().d, repo().r, ctx);
    expect(t.writes(PHOTO_WRITE)).toBe(false);
    expect(t.specs.map((s) => s.name)).toEqual([PHOTO_VIEW, PHOTO_WRITE, PHOTO_DAY_VIEW, PHOTO_DAY_WRITE]);
  });

  it('tells the agent the format, never to invent a figure, and to propose a photo before making one', () => {
    const lines = photoLines().join('\n');
    expect(lines).toContain(PHOTO_WRITE);
    expect(lines).toContain('Nunca inventes una cifra');
    expect(lines).toContain('no te la hagas por tu cuenta');
  });
});
