// What every visit to the web app downloads, read from a finished web build: prints its size, and fails if three.js is
// in it (docs/plans/ongoing/desktop-web.md, «The first load»). ghostaff-ai/web's scripts/build-with-app.sh runs it on
// each deploy (not a script of package.json: those count in the native fingerprint). __tests__/webFirstLoad.test.ts looks at the imports
// before that, on each pull request.
//
//   node scripts/check-first-load.mjs <the build's folder>

import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';

const THREE = 'WebGLRenderer';
const out = process.argv[2];
const kb = (bytes) => `${Math.round(bytes / 1000)} KB`;
const fail = (why) => {
  console.error(`check-first-load: ${why}`);
  process.exit(1);
};

const html = readFileSync(join(out, 'index.html'), 'utf8');
const paths = [...html.matchAll(/<script src="[^"]*?(\/_expo\/[^"]+\.js)"/g)].map((m) => join(out, m[1]));
if (!paths.length) fail(`${out}/index.html loads no scripts: has the build changed its shape?`);

let raw = 0;
let sent = 0;
for (const path of paths) {
  const code = readFileSync(path);
  if (code.includes(THREE)) fail(`three.js is in ${basename(path)}, which every visit downloads. Only components/ghost/LiveGhost.tsx may import it, through import().`);
  raw += code.length;
  sent += brotliCompressSync(code).length;
}

// The name this looks for must still be one three.js has, or it would find nothing wherever three.js was.
const scripts = dirname(paths[0]);
if (!readdirSync(scripts).some((f) => f.endsWith('.js') && readFileSync(join(scripts, f)).includes(THREE))) {
  fail(`no file of the build has «${THREE}»: three.js calls it something else now, so this check looks for nothing`);
}
console.log(`The first load's code: ${kb(sent)} compressed (${kb(raw)} raw), without three.js`);
