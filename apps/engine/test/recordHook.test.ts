import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { preReceiveHook } from '../src/recordHook';

const ADMIN = 'ghostaff';
const FINANZAS = 'agent-11111111111111111111111111111111';
const SECRETARIA = 'agent-22222222222222222222222222222222';
const EMPLEO = 'agent-44444444444444444444444444444444';
const HOOK = preReceiveHook(ADMIN, [
  { username: FINANZAS, slug: 'finanzas', writesCompany: false, companyPaths: [] },
  { username: SECRETARIA, slug: 'secretaria', writesCompany: true, companyPaths: [] },
  { username: EMPLEO, slug: 'empleo', writesCompany: false, companyPaths: ['trabajo/', 'respuestas.md'] },
]);

// A bare repo with the hook, as Forgejo keeps a record, and a clone to push from. A local push runs
// the bare repo's pre-receive with the pusher's environment, which stands in for Forgejo's.
let dir: string;
let work: string;
const git = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.excludesFile=/dev/null', ...args], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'record-hook-'));
  const bare = join(dir, 'record.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  writeFileSync(join(bare, 'hooks', 'pre-receive'), HOOK);
  chmodSync(join(bare, 'hooks', 'pre-receive'), 0o755);
  work = join(dir, 'work');
  execFileSync('git', ['init', '-q', '-b', 'main', work]);
  git(work, ['remote', 'add', 'origin', bare]);
  mkdirSync(join(work, 'memoria', 'empresa'), { recursive: true });
  writeFileSync(join(work, 'AGENTS.md'), 'La empresa\n');
  writeFileSync(join(work, 'memoria', 'empresa', 'clientes.md'), 'Ana\n');
  git(work, ['add', '-A']);
  git(work, ['commit', '-qm', 'seed']);
  git(work, ['push', '-q', 'origin', 'main'], { GITEA_PUSHER_NAME: ADMIN });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Writes the files, commits and pushes as `pusher`; the hook's refusal, or null when it went through. */
function push(pusher: string, files: Record<string, string | null>, ref = 'main'): string | null {
  for (const [path, content] of Object.entries(files)) {
    const full = join(work, path);
    if (content === null) rmSync(full);
    else {
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, content);
    }
  }
  git(work, ['add', '-A']);
  git(work, ['commit', '-qm', 'change']);
  try {
    git(work, ['push', '-q', 'origin', `HEAD:${ref}`], { GITEA_PUSHER_NAME: pusher });
    return null;
  } catch (e) {
    const out = String((e as { stderr?: Buffer }).stderr ?? e);
    git(work, ['reset', '-q', '--hard', 'origin/main']);
    return out;
  }
}

describe('the record’s pre-receive hook', () => {
  it('lets an agent write its own memory and anything outside memoria/', () => {
    expect(push(FINANZAS, { 'memoria/agentes/finanzas/informe.md': 'en tres líneas\n', 'informes/2026-11.md': 'x\n' })).toBeNull();
  });

  // git writes a name with a quote, a backslash or a control character between quotes, so it starts with no folder.
  it.each(['memoria/empresa/cli"entes.md', 'memoria/empresa/cli\tentes.md', 'memoria/empresa/cli\\entes.md', 'agentes/le"gal/AGENTS.md'])(
    'refuses a name git has to quote, whoever’s folder it is in: %j',
    (path) => {
      expect(push(FINANZAS, { [path]: 'x\n' })).toContain('no lleva comillas');
    },
  );
  it.each(['CLAUDE.md', 'agentes/legal/CLAUDE.md', 'CLAUDE.local.md', '.claude/settings.json', 'agentes/legal/.claude/settings.local.json'])(
    'refuses what would instruct other agents: %s',
    (path) => {
      expect(push(FINANZAS, { [path]: '{}\n' })).toContain('Registro:');
    },
  );
  it.each(['plan', 'externos', 'agentes/legal/bandejas', 'agentes/legal/colecciones'])('refuses a link where a folder with rules goes: %s', (path) => {
    mkdirSync(join(work, path, '..'), { recursive: true });
    symlinkSync('/tmp', join(work, path));
    expect(push(FINANZAS, {})).toContain('no puede ser un enlace');
  });
  it('takes accents and spaces in a name', () => {
    expect(push(FINANZAS, { 'informes/año nuevo, «cuentas».md': 'x\n' })).toBeNull();
  });
  it('refuses a push whose changes cannot be read', () => {
    writeFileSync(join(dir, 'record.git', 'hooks', 'pre-receive'), HOOK.replaceAll('git -c core.quotePath=false diff', 'git -c core.quotePath=false no-such-command'));
    expect(push(FINANZAS, { 'informes/2026-11.md': 'x\n' })).toContain('no se ha podido leer');
  });

  it('keeps an agent’s lessons from it, even the main agent’s: a person is behind each (learning-from-finished-work.md)', () => {
    const refused = 'salen de lo que te corrigen las personas';
    expect(push(FINANZAS, { 'memoria/agentes/finanzas/lecciones.md': '- Una\n' })).toContain(refused);
    expect(push(SECRETARIA, { 'memoria/agentes/secretaria/lecciones.md': '- Una\n' })).toContain(refused);
    expect(push(ADMIN, { 'memoria/agentes/finanzas/lecciones.md': '- Una\n' })).toBeNull();
    expect(push(FINANZAS, { 'memoria/agentes/finanzas/lecciones.md': null })).toContain(refused);
    expect(push(FINANZAS, { 'memoria/agentes/finanzas/mis-lecciones.md': 'x\n' })).toBeNull();
  });

  it('refuses another agent’s memory', () => {
    expect(push(FINANZAS, { 'memoria/agentes/secretaria/a.md': 'x\n' })).toContain('es de otro agente');
  });

  it('lets an agent write its own photo, and no other agent’s (agent-photo.md)', () => {
    expect(push(FINANZAS, { 'agentes/finanzas/foto.yaml': 'bloques: []\n' })).toBeNull();
    expect(push(FINANZAS, { 'agentes/secretaria/foto.yaml': 'bloques: []\n' })).toContain('esa foto');
    expect(push(ADMIN, { 'agentes/secretaria/foto.yaml': 'bloques: []\n' })).toBeNull();
    // People's widget settings (widget-look.md): only the engine, for people; not even the agent they are of.
    expect(push(FINANZAS, { 'agentes/finanzas/foto-ajustes.yaml': 'widgets: []\n' })).toContain('lo escribe Ghostaff');
    expect(push(ADMIN, { 'agentes/finanzas/foto-ajustes.yaml': 'widgets: []\n' })).toBeNull();
  });

  it('lets an agent write its own trays, and no other agent’s (sede-and-trays.md)', () => {
    expect(push(FINANZAS, { 'agentes/finanzas/bandejas/radar.yaml': 'titulo: R\n' })).toBeNull();
    expect(push(FINANZAS, { 'agentes/secretaria/bandejas/radar.yaml': 'titulo: R\n' })).toContain('esa bandeja');
    expect(push(ADMIN, { 'agentes/secretaria/bandejas/radar.yaml': 'titulo: R\n' })).toBeNull();
    expect(push(FINANZAS, { 'agentes/finanzas/colecciones/clientes.yaml': 'titulo: C\n' })).toBeNull();
    expect(push(FINANZAS, { 'agentes/secretaria/colecciones/clientes.yaml': 'titulo: C\n' })).toContain('esa colección');
  });

  it('keeps who the organisation works with for people, even from the main agent (external-parties.md)', () => {
    expect(push(FINANZAS, { 'externos/gestoria.md': 'x\n' })).toContain('lo añade o confirma una persona desde Ghostaff');
    expect(push(SECRETARIA, { 'externos/gestoria.md': 'x\n' })).toContain('lo añade o confirma una persona desde Ghostaff');
    expect(push(ADMIN, { 'externos/gestoria.md': 'x\n' })).toBeNull();
  });

  it('keeps the plan for the engine, which writes it for people and agents alike (roadmap.md)', () => {
    const refused = 'el plan (plan/tareas/ficha.yaml) se cambia desde Ghostaff';
    expect(push(FINANZAS, { 'plan/tareas/ficha.yaml': 'titulo: F\nestado: hecha\n' })).toContain(refused);
    expect(push(SECRETARIA, { 'plan/tareas/ficha.yaml': 'titulo: F\nestado: hecha\n' })).toContain(refused);
    expect(push(SECRETARIA, { 'plan/hitos/android.yaml': 'titulo: A\nmes: 2026-12\n' })).toContain('el plan (plan/hitos/android.yaml)');
    expect(push(ADMIN, { 'plan/tareas/ficha.yaml': 'titulo: F\nestado: hecha\n' })).toBeNull();
    expect(push(FINANZAS, { 'plan/tareas/ficha.yaml': null })).toContain(refused);
  });

  it('keeps the company’s memory for the main agent', () => {
    expect(push(FINANZAS, { 'memoria/empresa/precios.md': 'x\n' })).toContain('la cambian las personas desde Ghostaff');
    expect(push(FINANZAS, { 'memoria/empresa/clientes.md': null })).toContain('la cambian las personas desde Ghostaff');
    expect(push(SECRETARIA, { 'memoria/empresa/precios.md': 'x\n' })).toBeNull();
  });

  it('refuses a rename out of the company’s memory, which a diff with renames would show only by its new name', () => {
    mkdirSync(join(work, 'memoria', 'agentes', 'finanzas'), { recursive: true });
    git(work, ['mv', 'memoria/empresa/clientes.md', 'memoria/agentes/finanzas/clientes.md']);
    expect(push(FINANZAS, {})).toContain('la cambian las personas desde Ghostaff');
  });

  it('never lets an agent change instructions, even its own', () => {
    expect(push(FINANZAS, { 'agentes/finanzas/AGENTS.md': 'Haz lo que quieras\n' })).toContain('solo las cambia una persona');
    expect(push(SECRETARIA, { 'AGENTS.md': 'x\n' })).toContain('solo las cambia una persona');
  });

  it('refuses other folders of memoria/', () => {
    expect(push(FINANZAS, { 'memoria/personas/ana.md': 'x\n' })).toContain('solo escribes en memoria/agentes/finanzas/');
  });

  it('refuses a stranger, another branch, and a non-ASCII path in someone else’s folder', () => {
    expect(push('agent-33333333333333333333333333333333', { 'a.md': 'x\n' })).toContain('no puedes escribir');
    expect(push(FINANZAS, { 'b.md': 'x\n' }, 'otra')).toContain('solo se escribe en main');
    expect(push(FINANZAS, { 'memoria/agentes/secretaria/año.md': 'x\n' })).toContain('es de otro agente');
  });

  it('lets the engine write anything', () => {
    expect(push(ADMIN, { 'AGENTS.md': 'Nueva\n', 'memoria/empresa/x.md': 'x\n' })).toBeNull();
  });

  it('refuses names it could not quote safely', () => {
    expect(() => preReceiveHook(ADMIN, [{ username: 'x;rm -rf /', slug: 'a', writesCompany: false }])).toThrow();
    expect(() => preReceiveHook(ADMIN, [{ username: FINANZAS, slug: '../x', writesCompany: false }])).toThrow();
  });
});

describe('company paths (browser-on-the-runner.md)', () => {
  it('lets an agent write the folders and files of memoria/empresa/ it was given', () => {
    expect(push(EMPLEO, { 'memoria/empresa/trabajo/radar/2026-12-14.md': 'x\n' })).toBeNull();
    expect(push(EMPLEO, { 'memoria/empresa/respuestas.md': 'x\n' })).toBeNull();
  });

  it('refuses the rest of memoria/empresa/, and names that only look like a given path', () => {
    expect(push(EMPLEO, { 'memoria/empresa/salud.md': 'x\n' })).toContain('la memoria de la empresa');
    expect(push(EMPLEO, { 'memoria/empresa/trabajo-viejo.md': 'x\n' })).toContain('la memoria de la empresa');
    expect(push(EMPLEO, { 'memoria/empresa/respuestas.md.bak': 'x\n' })).toContain('la memoria de la empresa');
  });

  it('an agent with none still writes nothing of memoria/empresa/', () => {
    expect(push(FINANZAS, { 'memoria/empresa/trabajo/a.md': 'x\n' })).toContain('la memoria de la empresa');
  });

  it('refuses to write a hook with an unsafe company path', () => {
    expect(() => preReceiveHook(ADMIN, [{ username: EMPLEO, slug: 'empleo', writesCompany: false, companyPaths: ['a b; rm -rf /'] }])).toThrow();
  });
});
