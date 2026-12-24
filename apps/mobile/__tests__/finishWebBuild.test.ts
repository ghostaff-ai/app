import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// scripts/finish-web-build.mjs (docs/plans/ongoing/desktop-web.md, «The first load») on a small made-up build with
// the shape Expo gives the real one, whose modules are numbered by scripts/web-module-ids.js, as metro.config.js does.

const root = resolve(__dirname, '..');
const { isPackageId, moduleId, moduleIdFactory } = require('../scripts/web-module-ids') as {
  isPackageId: (id: number) => boolean;
  moduleId: (file: string) => number;
  moduleIdFactory: (repoRoot: string, idOf?: (file: string) => number) => () => (file: string) => number;
};
const SCREENS = ['app/_layout.tsx', 'app/(app)/_layout.tsx', 'app/(app)/(tabs)/_layout.tsx', 'app/(app)/(tabs)/index.tsx'];
const FONTS = ['Rubik_500Medium', 'Rubik_600SemiBold'];
const JS = '_expo/static/js/web';
const RUNTIME = `__expo-metro-runtime-${'0'.repeat(32)}.js`;

const hash = (text: string) => createHash('md5').update(text).digest('hex');
const def = (file: string, code: string, deps: unknown = []) => `__d(function(g,r,i,a,m,e,d){${code}},${moduleId(file)},${JSON.stringify(deps)});`;
const screenFile = (screen: string) => `screen-${hash(screen)}.js`;
const fontUrl = (font: string) => `/app/assets/__node_modules/.pnpm/rubik@1/${font}.${hash(font)}.ttf`;

const REACT = def('node_modules/react/index.js', 'm.exports="react"');
// Several lines, as a package's licence leaves it.
const MARKED = def('node_modules/marked/index.js', '\n/**\n * @license Marked\n */\nm.exports="marked"');
const CONSTANTS = def('node_modules/expo-constants/index.js', 'm.exports={config:1}');
const LOADER = def('node_modules/loader/index.js', 'r(9)', { 0: 9, paths: { 9: `/app/${JS}/${screenFile(SCREENS[0]!)}` } });
const FONT_MODULES = FONTS.map((f) => def(`node_modules/rubik/${f}.ttf`, `m.exports="${fontUrl(f)}"`));
const SHARED = def('apps/mobile/lib/shared.ts', 'e.a=1');
const ENTRY_ID = moduleId('node_modules/expo-router/entry.js');
const ENTRY = def('node_modules/expo-router/entry.js', 'g.began=1');
const routes = (paths: Record<string, unknown>) => def('apps/mobile/app?ctx=1', 'e.routes=1', { 0: 1, paths });
const PATHS = Object.fromEntries(SCREENS.map((s) => [moduleId(`apps/mobile/${s}`), `/app/${JS}/${screenFile(s)}`]));

type Build = { common?: string[]; entry?: string[]; more?: Record<string, string | null>; html?: (html: string) => string };
const builds: string[] = [];
afterAll(() => builds.forEach((b) => rmSync(b, { recursive: true })));

function build({ common = [MARKED, SHARED, CONSTANTS, LOADER, ...FONT_MODULES], entry = [ENTRY, routes(PATHS), REACT, `__r(${ENTRY_ID});`], more = {}, html = (h) => h }: Build = {}) {
  const out = mkdtempSync(join(tmpdir(), 'finish-web-'));
  builds.push(out);
  const [commonCode, entryCode] = [common.join('\n'), entry.join('\n')];
  const [commonFile, entryFile] = [`__common-${hash(commonCode)}.js`, `entry-${hash(entryCode)}.js`];
  const files: Record<string, string | null> = {
    [`${JS}/${RUNTIME}`]: 'var runtime=1;',
    [`${JS}/${commonFile}`]: `${commonCode}\n//# sourceMappingURL=/app/${JS}/${commonFile}.map`,
    [`${JS}/${commonFile}.map`]: '{}',
    [`${JS}/${entryFile}`]: entryCode,
    ...Object.fromEntries(SCREENS.map((s) => [`${JS}/${screenFile(s)}`, def(`apps/mobile/${s}`, 'e.default=1')])),
    ...Object.fromEntries(FONTS.map((f) => [fontUrl(f).slice('/app/'.length), 'font'])),
    'index.html': html(
      `<html><head><title>Ghostaff</title></head><body><div id="root"></div>${[RUNTIME, commonFile, entryFile].map((f) => `<script src="/app/${JS}/${f}" defer></script>`).join('')}</body></html>`,
    ),
    ...more,
  };
  for (const [name, text] of Object.entries(files)) {
    if (text === null) continue;
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), text);
  }
  return out;
}

const contents = (out: string): Record<string, string> =>
  Object.fromEntries((readdirSync(out, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => [join(f.parentPath, f.name), readFileSync(join(f.parentPath, f.name), 'utf8')]));
const run = (out: string, script = 'finish-web-build.mjs') => spawnSync('node', [join(root, 'scripts', script), out], { encoding: 'utf8' });
const read = (out: string, kind: string) => {
  const names = readdirSync(join(out, JS)).filter((f) => f.startsWith(`${kind}-`));
  expect(names).toHaveLength(1);
  return { name: names[0]!, code: readFileSync(join(out, JS, names[0]!), 'utf8') };
};
/** It says why and leaves the build as it was. */
function refuses(out: string, why: string) {
  const before = contents(out);
  const { status, stderr } = run(out);
  expect(stderr).toContain(why);
  expect(status).toBe(1);
  expect(contents(out)).toEqual(before);
}

describe('a build it knows', () => {
  it('moves the packages to a file of their own, by number, and leaves ours, the config and what names our files', () => {
    const out = build();
    expect(run(out)).toMatchObject({ status: 0, stderr: '' });
    const vendor = read(out, '__vendor');
    const byNumber = [REACT, MARKED, ENTRY, ...FONT_MODULES].sort((a, b) => idOf(a) - idOf(b));
    expect(vendor).toEqual({ name: `__vendor-${hash(byNumber.join('\n'))}.js`, code: byNumber.join('\n') });
    const common = [SHARED, CONSTANTS, LOADER].join('\n');
    expect(read(out, '__common')).toEqual({ name: `__common-${hash(common)}.js`, code: common });
    const entry = [routes(PATHS), `__r(${ENTRY_ID});`].join('\n');
    expect(read(out, 'entry')).toEqual({ name: `entry-${hash(entry)}.js`, code: entry });
    // The rewritten files' maps would point at the wrong lines.
    expect(readdirSync(join(out, JS)).filter((f) => f.endsWith('.map'))).toEqual([]);
  });

  it('loads the packages before the rest, and asks at once for the first screen and the font', () => {
    const out = build();
    run(out);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect([...html.matchAll(/<script src="\/app\/_expo\/static\/js\/web\/([^"]+)" defer>/g)].map((m) => m[1])).toEqual([RUNTIME, ...['__vendor', '__common', 'entry'].map((k) => read(out, k).name)]);
    const head = html.slice(0, html.indexOf('</head>'));
    for (const s of SCREENS) expect(head).toContain(`<link rel="preload" as="script" href="/app/${JS}/${screenFile(s)}">`);
    for (const f of FONTS) expect(head).toContain(`<link rel="preload" as="font" type="font/ttf" href="${fontUrl(f)}" crossorigin>`);
  });

  it('keeps the packages file’s name when only our code changes', () => {
    const [one, two] = [build(), build({ common: [def('apps/mobile/lib/new.ts', 'e.b=2'), ...FONT_MODULES, LOADER, CONSTANTS.replace('config:1', 'config:2'), SHARED.replace('a=1', 'a=3'), MARKED] })];
    run(one);
    run(two);
    expect(read(two, '__vendor').name).toBe(read(one, '__vendor').name);
    expect(read(two, '__common').name).not.toBe(read(one, '__common').name);
  });

  it('says so the second time, and changes nothing', () => {
    const out = build();
    run(out);
    refuses(out, 'already finished');
  });

  it('counts the packages in the first load (check-first-load.mjs)', () => {
    const three = 'class WebGLRenderer{}';
    const good = build({ more: { [`${JS}/LiveGhost-1.js`]: three } });
    run(good);
    expect(run(good, 'check-first-load.mjs')).toMatchObject({ status: 0, stderr: '' });
    const bad = build({ common: [MARKED, SHARED, ...FONT_MODULES, def('node_modules/three/index.js', three)] });
    run(bad);
    expect(run(bad, 'check-first-load.mjs').stderr).toContain(`three.js is in ${read(bad, '__vendor').name}`);
  });
});

const idOf = (statement: string) => Number(/},(\d+),[^\n]*\);$/.exec(statement)![1]);

describe('a build it does not know', () => {
  it.each<[string, Build, string]>([
    ['a module twice', { entry: [ENTRY, routes(PATHS), REACT, MARKED, `__r(${ENTRY_ID});`] }, 'a module is there twice'],
    ['code that is not a module', { common: ['var x=1;', MARKED, SHARED, ...FONT_MODULES] }, 'neither a module nor a start'],
    ['a file cut short', { common: [MARKED, SHARED.slice(0, -8)] }, 'not a list of modules'],
    ['a module that would be lost: two in one statement', { common: [MARKED, `${SHARED}${CONSTANTS}`, ...FONT_MODULES] }, 'could not be read module by module'],
    ['no start', { entry: [ENTRY, routes(PATHS), REACT] }, 'would not start as it did'],
    ['a start in the shared file', { common: [MARKED, SHARED, ...FONT_MODULES, '__r(1);'] }, 'would not start as it did'],
    ['a module after the start', { entry: [ENTRY, REACT, `__r(${ENTRY_ID});`, routes(PATHS)] }, 'starts the app before its last module'],
    ['numbers that are Metro’s own', { common: ['__d(function(){},1,[]);'], entry: ['__d(function(){},2,[]);', '__r(2);'] }, 'no package found'],
    ['another script in the page', { html: (h) => h.replace('</body>', '<script>1</script></body>') }, 'changed its shape'],
    ['one file less in the page', { html: (h) => h.replace(/<script src="[^"]*__common[^>]*><\/script>/, '') }, 'changed its shape'],
    ['a screen that is in no file', { entry: [ENTRY, routes({ ...PATHS, [moduleId(`apps/mobile/${SCREENS[3]}`)]: undefined }), REACT, `__r(${ENTRY_ID});`] }, 'app/(app)/(tabs)/index.tsx has 0 addresses'],
    ['a screen with two addresses', { common: [MARKED, SHARED, ...FONT_MODULES, def('apps/mobile/x.ts', '', { paths: { [moduleId(`apps/mobile/${SCREENS[0]}`)]: `/app/${JS}/other.js` } })] }, 'app/_layout.tsx has 2 addresses'],
    ['a screen’s file missing', { more: { [`${JS}/${screenFile(SCREENS[1]!)}`]: null } }, 'is not in the build'],
    ['a screen’s file with another screen', { more: { [`${JS}/${screenFile(SCREENS[1]!)}`]: SHARED } }, 'does not have app/(app)/_layout.tsx'],
    ['a font in no file', { common: [MARKED, SHARED, FONT_MODULES[0]!] }, 'Rubik_600SemiBold has 0 addresses'],
    ['a font that was not exported', { more: { [fontUrl(FONTS[0]!).slice('/app/'.length)]: null } }, 'is not in the build'],
  ])('%s', (_, shape, why) => refuses(build(shape), why));

  it('another file that names the ones to rename', () => {
    const common = hash([MARKED, SHARED, CONSTANTS, LOADER, ...FONT_MODULES].join('\n'));
    refuses(build({ more: { [`${JS}/other.js`]: `"__common-${common}.js"` } }), 'other.js names a file');
  });

  it('no build at all', () => {
    const { status, stderr } = run(join(tmpdir(), 'no-such-build'));
    expect(status).toBe(1);
    expect(stderr).toContain('no web build at');
  });
});

describe('what it asks for at once is what the app opens with', () => {
  const script = readFileSync(join(root, 'scripts/finish-web-build.mjs'), 'utf8');
  const list = (name: string) => [...new RegExp(`const ${name} = \\[([^\\n]*)\\];`).exec(script)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it('its screens are the app’s', () => {
    expect(list('FIRST_SCREEN')).toEqual(SCREENS);
    for (const s of SCREENS) expect(existsSync(join(root, s))).toBe(true);
  });

  it('its fonts are the ones the first layout waits for', () => {
    const layout = readFileSync(join(root, 'app/_layout.tsx'), 'utf8');
    expect(list('FONTS')).toEqual(/useFonts\(\{ ([^}]+) \}\)/.exec(layout)![1]!.split(', '));
  });
});

describe('the numbers (web-module-ids.js)', () => {
  it('come from the path in the repo, so another checkout or order gives the same', () => {
    const [one, two] = [moduleIdFactory('/a/repo')(), moduleIdFactory('/b/other')()];
    const files = ['apps/mobile/app/_layout.tsx', 'node_modules/react/index.js', 'packages/shared/src/a.ts'];
    const ids = files.map((f) => one(`/a/repo/${f}`));
    expect([...files].reverse().map((f) => two(`/b/other/${f}`)).reverse()).toEqual(ids);
    expect(ids).toEqual(files.map(moduleId));
    expect(one('/a/repo/apps/mobile/app/_layout.tsx')).toBe(ids[0]);
    expect(one('\0polyfill:x')).toBe(moduleId('\0polyfill:x'));
  });

  it('put a package in a range of its own, except the one that carries the app’s config', () => {
    const pkg = (f: string) => isPackageId(moduleId(f));
    expect(pkg('node_modules/.pnpm/react@19/node_modules/react/index.js')).toBe(true);
    expect(pkg('packages/shared/src/a.ts')).toBe(false);
    expect(pkg('node_modules/.pnpm/expo-constants@1/node_modules/expo-constants/build/Constants.js')).toBe(false);
  });

  it('stop the build when two files get the same one', () => {
    const id = moduleIdFactory('/a', () => 7)();
    id('/a/one.ts');
    expect(id('/a/one.ts')).toBe(7);
    expect(() => id('/a/two.ts')).toThrow('one.ts and two.ts get the same number');
  });
});
