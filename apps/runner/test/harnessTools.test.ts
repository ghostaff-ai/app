import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordInstructions, runSkills, skillsIn } from '../src/harness/instructions';
import { builtInTools, type JobTools, MAX_OUTPUT, type ToolsContext } from '../src/harness/tools';

// The tools of a long job on real files and commands.

// Glob and Grep run ripgrep, as the runner's image has it. A machine without an `rg` binary skips their tests;
// CI never does, so a runner image without ripgrep fails there instead of passing quietly.
const hasRg = !!process.env.CI || spawnSync('rg', ['--version']).status === 0;

let home: string;
let cwd: string;
const ALL = ['Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebFetch', 'Skill', 'TodoWrite'];

const tools = (allowed = ALL, guard: (c: string, d: string) => string | null = () => null, more: Pick<ToolsContext, 'web' | 'fetch'> = {}): JobTools =>
  builtInTools({ cwd, home, env: { PATH: process.env.PATH, HOME: home }, guard, skills: skillsIn(join(cwd, '.claude', 'skills'), () => {}), ...more }, allowed);

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'harness-')));
  cwd = join(home, 'registro');
  mkdirSync(cwd);
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('Bash', () => {
  it('keeps the folder it ends in, and tells a failure with its code', async () => {
    const t = tools();
    mkdirSync(join(cwd, 'dentro'));
    expect(await t.run('Bash', { command: 'cd dentro && echo hola' })).toEqual({ content: 'hola', isError: false });
    expect((await t.run('Bash', { command: 'pwd' })).content).toBe(join(cwd, 'dentro'));
    const failed = await t.run('Bash', { command: 'cd ..; echo mal >&2; exit 3' });
    expect(failed).toEqual({ content: 'mal\n[Código de salida 3]', isError: true });
    expect((await t.run('Bash', { command: 'pwd' })).content).toBe(cwd);
  });

  it('goes back to the job’s folder when the one it was in is gone', async () => {
    const t = tools();
    await t.run('Bash', { command: 'mkdir wt && cd wt' });
    expect((await t.run('Bash', { command: `rm -rf ${join(cwd, 'wt')}` })).content).toContain(`sigues en ${cwd}`);
    expect((await t.run('Bash', { command: 'pwd' })).content).toBe(cwd);
    await t.run('Bash', { command: 'mkdir wt && cd wt' });
    rmSync(join(cwd, 'wt'), { recursive: true });
    // Glob, run from a folder that is gone, finds nothing rather than failing (it needs ripgrep: see hasRg).
    if (hasRg) expect(await t.run('Glob', { pattern: '*.ts' })).toEqual({ content: 'Ningún fichero.', isError: false });
    expect((await t.run('Bash', { command: 'pwd' })).content).toBe(cwd);
  });

  it('runs nothing the guard blocks, nor when the guard itself fails, and the guard is told where it is', async () => {
    const asked: string[] = [];
    const t = tools(ALL, (c, d) => {
      asked.push(d);
      if (c.includes('roto')) throw new Error('sin git');
      return c.includes('push') ? 'no se empuja.' : null;
    });
    mkdirSync(join(cwd, 'dentro'));
    await t.run('Bash', { command: 'cd dentro' });
    expect(await t.run('Bash', { command: 'touch a; git push' })).toMatchObject({ isError: true, content: expect.stringContaining('no se empuja') });
    expect(await t.run('Bash', { command: 'touch a; roto' })).toMatchObject({ isError: true });
    expect((await t.run('Bash', { command: 'ls' })).content).toBe('(sin salida)');
    expect(asked[1]).toBe(join(cwd, 'dentro'));
  });

  it('stops a command that takes too long with all it started, and does not wait for what it leaves behind', async () => {
    const t = tools();
    const slow = await t.run('Bash', { command: `(sleep 3; touch ${home}/vivo) & echo antes; sleep 30`, timeout: 1000 });
    expect(slow).toMatchObject({ isError: true, content: expect.stringContaining('antes') });
    const started = Date.now();
    expect((await t.run('Bash', { command: 'sleep 20 & echo listo' })).content).toBe('listo');
    expect(Date.now() - started).toBeLessThan(5000);
    await new Promise((r) => setTimeout(r, 2500));
    expect((await t.run('Bash', { command: `ls ${home}` })).content).toBe('registro');
  }, 15_000);

  it('cuts the middle of a long output', async () => {
    const out = (await tools().run('Bash', { command: 'echo inicio; head -c 500000 /dev/zero | tr "\\0" x; echo; echo fin' })).content;
    expect(out.length).toBeLessThan(MAX_OUTPUT + 200);
    expect(out).toMatch(/^inicio/);
    expect(out).toMatch(/caracteres quitados[\s\S]*fin$/);
  });
});

describe('files', () => {
  const file = () => join(cwd, 'a.md');

  it('changes only what it has read as it stands, and exactly', async () => {
    writeFileSync(file(), 'uno\ndos\ndos\n');
    const t = tools();
    expect(await t.run('Edit', { file_path: 'a.md', old_string: 'uno', new_string: 'x' })).toMatchObject({ isError: true, content: expect.stringContaining('Lee') });
    expect(await t.run('Write', { file_path: 'a.md', content: 'x' })).toMatchObject({ isError: true });
    expect((await t.run('Read', { file_path: 'a.md' })).content).toBe('1\tuno\n2\tdos\n3\tdos');
    expect(await t.run('Edit', { file_path: 'a.md', old_string: 'dos', new_string: 'x' })).toMatchObject({ isError: true, content: expect.stringContaining('2 veces') });
    expect(await t.run('Edit', { file_path: 'a.md', old_string: 'uno', new_string: "$& $' $1" })).toMatchObject({ isError: false });
    expect(await t.run('Edit', { file_path: 'a.md', old_string: 'dos', new_string: 'tres', replace_all: true })).toMatchObject({ isError: false });
    expect(readFileSync(file(), 'utf8')).toBe("$& $' $1\ntres\ntres\n");
    await new Promise((r) => setTimeout(r, 20));
    writeFileSync(file(), 'otro\n');
    expect(await t.run('Edit', { file_path: 'a.md', old_string: 'otro', new_string: 'x' })).toMatchObject({ isError: true, content: expect.stringContaining('ha cambiado') });
  });

  it('writes a new file with its folders, empty too, and reads part of a long one', async () => {
    const t = tools();
    expect((await t.run('Write', { file_path: '~/nuevo/b.txt', content: '' })).isError).toBe(false);
    expect((await t.run('Read', { file_path: '~/nuevo/b.txt' })).content).toBe('(fichero vacío)');
    writeFileSync(file(), Array.from({ length: 5000 }, (_, i) => `l${i + 1}`).join('\n'));
    expect((await t.run('Read', { file_path: 'a.md', offset: 4999 })).content).toBe('4999\tl4999\n5000\tl5000');
    expect((await t.run('Read', { file_path: 'a.md' })).content).toContain('offset 2001');
  });

  it('shows a picture and refuses what is not text', async () => {
    writeFileSync(join(cwd, 'p.png'), Buffer.from('pix'));
    writeFileSync(join(cwd, 'x.bin'), Buffer.from([1, 0, 2]));
    const t = tools();
    expect((await t.run('Read', { file_path: 'p.png' })).images).toEqual([{ mediaType: 'image/png', data: 'cGl4' }]);
    expect((await t.run('Read', { file_path: 'x.bin' })).isError).toBe(true);
    expect((await t.run('Read', { file_path: 'nada' })).isError).toBe(true);
  });

  it.runIf(hasRg)('finds files by name and by what they say, never reading a pattern as an option', async () => {
    writeFileSync(file(), 'La factura\n--files\n');
    mkdirSync(join(cwd, 'sub'));
    writeFileSync(join(cwd, 'sub', 'b.ts'), 'nada\n');
    const t = tools();
    expect((await t.run('Glob', { pattern: '**/*.ts' })).content).toBe(join(cwd, 'sub', 'b.ts'));
    expect((await t.run('Grep', { pattern: 'FACTURA', '-i': true, output_mode: 'content' })).content).toBe(`${file()}:1:La factura`);
    expect((await t.run('Grep', { pattern: '--files' })).content).toBe(file());
    expect(await t.run('Grep', { pattern: 'no está' })).toEqual({ content: 'Nada.', isError: false });
    expect((await t.run('Grep', { pattern: '(' })).isError).toBe(true);
  });
});

it.runIf(hasRg)('finds by a pattern with a folder in it, from wherever it is told to look', async () => {
  const t = tools();
  const a = join(cwd, 'sub', 'src', 'a.ts');
  for (const f of [a, join(cwd, 'sub', 'node_modules', 'x', 'b.ts')]) await t.run('Write', { file_path: f, content: 'factura' });
  const found = async (tool: string, input: object) => (await t.run(tool, input)).content;
  expect(await found('Glob', { pattern: 'src/*.ts', path: 'sub' })).toBe(a);
  expect(await found('Glob', { pattern: join(cwd, 'sub', '**', '*.ts') })).toBe(a);
  expect(await found('Glob', { pattern: a })).toBe(a);
  expect(await found('Glob', { pattern: '../registro/sub/src/*.ts' })).toBe(a);
  expect(await found('Grep', { pattern: 'factura', glob: 'src/*.ts', path: 'sub' })).toBe(a);
  expect(await found('Grep', { pattern: 'factura', glob: join(cwd, 'sub', 'src', '*.ts') })).toBe(a);
  expect(await found('Grep', { pattern: 'factura', path: a })).toBe(a);
  expect((await t.run('Grep', { pattern: 'factura', glob: '/otro/*.ts' })).isError).toBe(true);
  expect((await t.run('Glob', { pattern: '*.ts', path: 'no-existe' })).isError).toBe(true);
});

it('reads a web page as text, and says what is not one', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/pdf') return void res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF');
    res.writeHead(req.url === '/no' ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' }).end('<h1>Hola</h1><script>x()</script><p>Qué tal</p>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The server is on this machine, which the real way there refuses.
  const t = tools(ALL, undefined, { fetch });
  try {
    expect(await tools().run('WebFetch', { url: `${url}/` })).toMatchObject({ isError: true });
    const page = await t.run('WebFetch', { url: `${url}/` });
    expect(page).toMatchObject({ isError: false, content: expect.stringMatching(/hola[\s\S]*Qué tal/i) });
    expect(page.content).not.toContain('x()');
    expect((await t.run('WebFetch', { url: `${url}/no` })).isError).toBe(true);
    expect((await t.run('WebFetch', { url: `${url}/pdf` })).isError).toBe(true);
    expect((await t.run('WebFetch', { url: 'file:///etc/passwd' })).isError).toBe(true);
  } finally {
    server.close();
  }
});

it('has only the tools the agent is allowed, and opens the record’s how-tos', async () => {
  const at = join(cwd, '.claude', 'skills', 'facturas');
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'SKILL.md'), '---\nname: facturas\ndescription: Cómo se archiva\n  una factura\n---\nPaso 1.');
  const t = tools(['Read', 'Skill', 'WebSearch']);
  expect(t.specs.map((s) => s.name)).toEqual(['Read', 'Skill']);
  expect(t.specs[1]!.description).toContain('- facturas: Cómo se archiva una factura');
  expect((await t.run('Skill', { skill: 'facturas' })).content).toContain(`${at}\n\nPaso 1.`);
  expect(await t.run('Bash', { command: 'echo no' })).toEqual({ content: 'No tienes la herramienta Bash.', isError: true });
});

it('adds the platform’s how-tos from the home, the record’s winning on the same name', () => {
  const write = (dir: string, name: string, description: string) => {
    mkdirSync(join(dir, '.claude', 'skills', name), { recursive: true });
    writeFileSync(join(dir, '.claude', 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\nCuerpo.`);
  };
  write(home, 'diseno', 'De la plataforma');
  write(home, 'facturas', 'De la plataforma');
  write(cwd, 'facturas', 'Del registro');
  expect(runSkills(cwd, home, () => {}).map((s) => [s.name, s.description])).toEqual([
    ['facturas', 'Del registro'],
    ['diseno', 'De la plataforma'],
  ]);
});

it('ships the platform’s diseno how-to in a form both harnesses read', () => {
  const skills = skillsIn(join(__dirname, '..', 'skills'), (e) => {
    throw e;
  });
  expect(skills.map((s) => s.name)).toEqual(['diseno']);
  expect(skills[0]!.body).toContain('mcp__ghostaff__generar_imagen');
  expect(skills[0]!.body).toContain('identidad.md');
  // Chromium picks the format from the extension: a cover leaves as a JPEG, text and logos as PNG (agent-images.md).
  expect(skills[0]!.body).toContain('--screenshot=/tmp/pieza.jpg');
  expect(skills[0]!.body).toMatch(/\*\*`\.png`\*\* para lo que es solo texto/);
});

it('reads the record’s instructions where Claude Code does, with the files they name', () => {
  expect(recordInstructions(cwd, home)).toBeNull();
  writeFileSync(join(cwd, 'AGENTS.md'), 'Reglas.\n@otras.md\n@no-esta.md\n');
  writeFileSync(join(cwd, 'otras.md'), 'Más reglas.\n@AGENTS.md');
  expect(recordInstructions(cwd, home)).toBe('Reglas.\nMás reglas.\n@AGENTS.md\n@no-esta.md\n');
  writeFileSync(join(cwd, 'CLAUDE.md'), 'De Claude.');
  expect(recordInstructions(cwd, home)).toBe('De Claude.');
});
