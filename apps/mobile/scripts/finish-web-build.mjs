// The last step of the web build served at ghostaff.ai/app, run on its folder after `pnpm export:web:hosted`
// (docs/plans/ongoing/desktop-web.md, «The first load»):
//   - the packages leave __common and entry for __vendor-<hash>.js, whose name only changes when a package does, so a
//     browser that has it keeps it across deploys;
//   - index.html asks at once for the first screen's files and the headings' font, which the app would otherwise ask
//     for one after another.
// It checks everything before it writes anything: a build it doesn't recognise fails and is left as it was, and the
// deploy with it. An export that never comes through here works too, only slower.
//
//   node scripts/finish-web-build.mjs <the build's folder>
//
// Not a script of package.json: those count in the phone's native fingerprint.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { isPackageId, moduleId } from './web-module-ids.js';

// What the team's screen needs (Equipo, where the app opens). __tests__/finishWebBuild.test.ts holds both lists to the app.
const FIRST_SCREEN = ['app/_layout.tsx', 'app/(app)/_layout.tsx', 'app/(app)/(tabs)/_layout.tsx', 'app/(app)/(tabs)/index.tsx'];
const FONTS = ['Rubik_500Medium', 'Rubik_600SemiBold'];

const out = process.argv[2];
const fail = (why) => {
  console.error(`finish-web-build: ${why}. Nothing was changed.`);
  process.exit(1);
};
if (!out || !existsSync(join(out, 'index.html'))) fail(`no web build at «${out ?? ''}» (usage: finish-web-build.mjs <the build's folder>)`);

const JS = '_expo/static/js/web';
const html = readFileSync(join(out, 'index.html'), 'utf8');
if (html.includes('/__vendor-')) fail('this build is already finished');

const tags = [...html.matchAll(/<script src="([^"]*)\/_expo\/static\/js\/web\/([^"/]+\.js)" defer><\/script>/g)].map(([tag, base, file]) => ({ tag, base, file }));
const kinds = tags.map((t) => t.file.replace(/-[0-9a-f]{32}\.js$/, ''));
if (kinds.join() !== '__expo-metro-runtime,__common,entry' || html.split('<script').length - 1 !== tags.length) {
  fail(`index.html loads ${kinds.join(', ') || 'no scripts'}, not the runtime, __common and entry: the build has changed its shape`);
}
const [, common, entry] = tags;
const base = common.base;

/** What a file does when it loads: the modules it defines, in order, and the ones it starts. */
function load(code, name) {
  const defined = [];
  const started = [];
  const context = vm.createContext({
    __d: (factory, id, deps) => defined.push({ id, deps, print: `${factory}|${JSON.stringify(deps)}` }),
    __r: (id) => started.push(id),
  });
  try {
    vm.runInContext(code, context);
  } catch (e) {
    fail(`${name} is not a list of modules (${e.message})`);
  }
  return { defined, started };
}

/** A file's statements, one module each, without the comments that name its source map. */
function statementsOf(file) {
  const code = readFileSync(join(out, JS, file), 'utf8');
  return code
    .split(/\n(?=__d\(|__r\(|\/\/# )/)
    .filter((s) => !s.startsWith('//# '))
    .map((text) => {
      if (!/^__[dr]\(/.test(text)) fail(`${file} has code that is neither a module nor a start: ${text.slice(0, 60)}`);
      const { defined, started } = load(text, file);
      if (defined.length + started.length !== 1) fail(`${file} could not be read module by module, at ${text.slice(0, 60)}`);
      return { text, module: defined[0] };
    });
}

const before = { common: statementsOf(common.file), entry: statementsOf(entry.file) };
// A package that names files of ours (it loads one later) changes with them, so it stays.
const moves = ({ module: m }) => !!m && isPackageId(m.id) && !m.deps?.paths;
const packages = [...before.common, ...before.entry].filter(moves).sort((a, b) => a.module.id - b.module.id);
if (!packages.length) fail('no package found: was it exported without WEB_BASE_URL (metro.config.js)?');

const named = (kind, statements) => {
  const code = statements.map((s) => s.text).join('\n');
  return { file: `${kind}-${createHash('md5').update(code).digest('hex')}.js`, code };
};
const vendor = named('__vendor', packages);
const newCommon = named('__common', before.common.filter((s) => !moves(s)));
const newEntry = named('entry', before.entry.filter((s) => !moves(s)));

// The same modules, once each, and the same starts, all after every module: read from the files as they will load.
const was = [common.file, entry.file].map((f) => load(readFileSync(join(out, JS, f), 'utf8'), f));
const is = [vendor, newCommon, newEntry].map((f) => load(f.code, f.file));
const printOf = (files) => files.flatMap((f) => f.defined).map((m) => `${m.id}|${m.print}`).sort();
const [printWas, printIs] = [printOf(was), printOf(is)];
const ids = is.flatMap((f) => f.defined).map((m) => m.id);
if (new Set(ids).size !== ids.length) fail('a module is there twice');
if (printWas.length !== printIs.length || printWas.some((p, i) => p !== printIs[i])) fail('the modules are not the same after moving them');
if (!was[1].started.length || was[0].started.length || is[0].started.length || is[1].started.length || is[2].started.join() !== was[1].started.join()) {
  fail('the app would not start as it did');
}
if (!/\n__r\([^\n]*\);?$/.test(newEntry.code) || /\n__r\([\s\S]*\n__d\(/.test(newEntry.code)) fail('entry starts the app before its last module');

const scripts = readdirSync(join(out, JS)).filter((f) => f.endsWith('.js'));
for (const f of scripts) {
  const code = readFileSync(join(out, JS, f), 'utf8').replace(/\n\/\/# [^\n]*/g, '');
  if (code.includes(common.file) || code.includes(entry.file)) fail(`${f} names a file that is about to be renamed`);
}

// The address of each preload is the very one the app asks for, or the browser would download it twice.
const attribute = (url) => (/^[\w./@+()[\]~-]+$/.test(url) ? url : fail(`an address this doesn't know how to write: ${url}`));
const only = (urls, what) => (urls.size === 1 ? [...urls][0] : fail(`${what} has ${urls.size} addresses in the build, not one`));
const onDisk = (url, what) => {
  const file = join(out, url.slice(base.length));
  if (!url.startsWith(`${base}/`) || !existsSync(file)) fail(`${what}: ${url} is not in the build`);
  return file;
};
const modules = is.flatMap((f) => f.defined);
const screens = FIRST_SCREEN.map((screen) => {
  const id = moduleId(`apps/mobile/${screen}`);
  const url = only(new Set(modules.flatMap((m) => m.deps?.paths?.[id] ?? [])), screen);
  if (!load(readFileSync(onDisk(url, screen), 'utf8'), url).defined.some((m) => m.id === id)) fail(`${url} does not have ${screen}`);
  return `<link rel="preload" as="script" href="${attribute(url)}">`;
});
const allCode = [vendor, newCommon, newEntry].map((f) => f.code).concat(scripts.filter((f) => f !== common.file && f !== entry.file).map((f) => readFileSync(join(out, JS, f), 'utf8')));
const fonts = FONTS.map((font) => {
  const address = new RegExp(`["'](/[^"'\\s]*/${font}\\.[0-9a-f]{32}\\.ttf)["']`, 'g');
  const url = only(new Set(allCode.flatMap((code) => [...code.matchAll(address)].map((m) => m[1]))), font);
  onDisk(url, font);
  return `<link rel="preload" as="font" type="font/ttf" href="${attribute(url)}" crossorigin>`;
});

const tagOf = (file) => `<script src="${base}/${JS}/${file}" defer></script>`;
if (html.split('</head>').length !== 2) fail('index.html has not one head');
const newHtml = html
  .replace('</head>', () => `${[...screens, ...fonts].join('\n')}\n</head>`)
  .replace(common.tag, () => tagOf(vendor.file) + tagOf(newCommon.file))
  .replace(entry.tag, () => tagOf(newEntry.file));

for (const old of [common.file, entry.file]) for (const f of [old, `${old}.map`]) rmSync(join(out, JS, f), { force: true });
for (const f of [vendor, newCommon, newEntry]) writeFileSync(join(out, JS, f.file), f.code);
writeFileSync(join(out, 'index.html'), newHtml);
console.log(`Finished the web build: ${packages.length} package modules in ${vendor.file}, ${screens.length + fonts.length} files asked for at once`);
