import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

// What the web app downloads before it shows anything (docs/plans/ongoing/desktop-web.md, «The first load»). Every
// screen is a file of its own, but what two of them share goes to one common file that every visit downloads, so a
// single plain import of three.js from a screen puts its 1.1 MB back there. This reads the app's imports as the web
// build does; scripts/check-first-load.mjs looks at the build itself, on each deploy.

const root = resolve(__dirname, '..');
const THREE_D = /^(three|@react-three\/fiber)(\/|$)/;
const EXTENSIONS = ['.web.tsx', '.web.ts', '.tsx', '.ts'];

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });

type Import = { name: string; later: boolean };

/** What a file imports: `later` for an `import()`, which the web downloads apart. Imports of types alone are left out. */
function importsOf(file: string): Import[] {
  const found: Import[] = [];
  const add = (node: ts.Node | undefined, later: boolean) => {
    if (node && ts.isStringLiteralLike(node)) found.push({ name: node.text, later });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      if (node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) add(node.moduleSpecifier, false);
    } else if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly) add(node.moduleSpecifier, false);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0], true);
      else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') add(node.arguments[0], false);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return found;
}

/** The app's file an import names, as the web build finds it; null for a package or an asset. */
function fileOf(name: string, from: string): string | null {
  const base = name.startsWith('@/') ? join(root, name.slice(2)) : name.startsWith('.') ? resolve(dirname(from), name) : null;
  if (!base) return null;
  const file = [base, ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => join(base, `index${e}`))].find((f) => existsSync(f) && statSync(f).isFile());
  if (!file) throw new Error(`${relative(root, from)} imports ${name}, which this test can't find`);
  return /\.tsx?$/.test(file) ? file : null;
}

const cache = new Map<string, Import[]>();
const read = (file: string) => cache.get(file) ?? cache.set(file, importsOf(file)).get(file)!;

/** From some files, all that comes with them: the way to three.js if there is one, and what is downloaded later. */
function follow(start: string[]) {
  const cameFrom = new Map<string, string | null>(start.map((f) => [f, null]));
  const later = new Set<string>();
  const wayToThree: string[] = [];
  for (const file of cameFrom.keys()) {
    for (const i of read(file)) {
      if (THREE_D.test(i.name) && !i.later && !wayToThree.length) {
        for (let f: string | null = file; f; f = cameFrom.get(f) ?? null) wayToThree.unshift(relative(root, f));
        wayToThree.push(i.name);
      }
      const target = fileOf(i.name, file);
      if (!target) continue;
      if (i.later) later.add(target);
      else if (!cameFrom.has(target)) cameFrom.set(target, file);
    }
  }
  return { wayToThree, later, files: cameFrom.size };
}

const screens = files(join(root, 'app')).filter((f) => /\.tsx?$/.test(f) && !/\.(native|ios|android)\.tsx?$/.test(f));

it('no screen brings three.js with it: it is downloaded when a ghost is about to be seen', () => {
  const all = follow(screens);
  // The test follows the app, not a handful of files it happened to find.
  expect(all.files).toBeGreaterThan(300);
  expect(all.wayToThree).toEqual([]);
});

it('only one file downloaded later has three.js: shared by two, it would go to the common file again', () => {
  const withThree = [...follow(screens).later].filter((f) => follow([f]).wayToThree.length > 0).map((f) => relative(root, f));
  expect(withThree).toEqual(['components/ghost/LiveGhost.tsx']);
});

describe('scripts/check-first-load.mjs, on a build', () => {
  const builds: string[] = [];
  afterAll(() => builds.forEach((b) => rmSync(b, { recursive: true })));
  /** A build with these scripts, the first ones loaded by its page. */
  const check = (code: Record<string, string>, loaded: string[]) => {
    const out = mkdtempSync(join(tmpdir(), 'first-load-'));
    builds.push(out);
    mkdirSync(join(out, '_expo/static/js/web'), { recursive: true });
    for (const [name, text] of Object.entries(code)) writeFileSync(join(out, '_expo/static/js/web', name), text);
    writeFileSync(join(out, 'index.html'), loaded.map((n) => `<script src="/app/_expo/static/js/web/${n}" defer></script>`).join(''));
    const { status, stderr } = spawnSync('node', [join(root, 'scripts/check-first-load.mjs'), out], { encoding: 'utf8' });
    return { status, stderr };
  };
  const three = 'class WebGLRenderer{}';

  it('passes with three.js in a file of its own', () => {
    expect(check({ '__common-1.js': 'a', 'LiveGhost-1.js': three }, ['__common-1.js'])).toEqual({ status: 0, stderr: '' });
  });

  it('fails with three.js in what every visit downloads', () => {
    const { status, stderr } = check({ '__common-1.js': three }, ['__common-1.js']);
    expect(status).toBe(1);
    expect(stderr).toContain('three.js is in __common-1.js');
  });

  it('fails, rather than pass, when it finds no scripts or no three.js anywhere', () => {
    expect(check({ 'LiveGhost-1.js': three }, []).status).toBe(1);
    expect(check({ '__common-1.js': 'a' }, ['__common-1.js']).status).toBe(1);
  });
});
