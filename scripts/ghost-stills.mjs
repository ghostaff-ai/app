#!/usr/bin/env node
// The still pictures of a dressed ghost (ghost-creator.md, design/README.md «The small pictures»). Wherever a ghost is
// small the app draws a picture, not the live 3D; a dressed one is drawn as layers stacked in one frame: the bare
// base, then each part it wears, so no combination needs a picture of its own and a new part needs no new build.
//
//   node scripts/ghost-stills.mjs base              # the bare base, smiling too, and its box: apps/mobile/assets/ghosts/parts/
//   node scripts/ghost-stills.mjs <part.glb>...     # each part's layer into supabase/storage/ghost-parts/
//   CHROMIUM=<path> …                               # the browser, when it isn't found by itself
//
// Drawn by three.js in a headless Chromium (software WebGL), with the app's own camera and studio room
// (components/ghost/camera.ts, GhostScene.tsx, stage.tsx), the ghost at rest, turned and lit as the six ghosts'
// pictures are (LOOK), so a dressed ghost sits beside them in a list. A part's layer is only its own pixels: the base
// is drawn first into depth alone, so what the body hides from the front stays hidden; a part that shows nothing from
// there (the backpack) has no layer. The frame is the base's: the bare base fills it 256 pixels high (the six ghosts'
// pictures' height), and a part's layer is cropped to its own pixels, with its box in that frame ([x, y, width,
// height], which may reach outside it: a hat above, a cape at the sides). The smiling base has the dark of each eye's
// lower part painted over with the body's colour round it, as the six ghosts' `-happy` pictures.
//
// A part's layer is named after its content, <part>-<sha256's first 12>.png, and replaces the part's previous one in
// the folder. It prints each part's picture and box for public.ghost_parts, to put in the migration that carries the
// part (scripts/ghost-parts.sh squeeze runs this for what it squeezes).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const THREE_DIR = join(ROOT, 'apps/mobile/node_modules/three');
const PARTS_ASSETS = join(ROOT, 'apps/mobile/assets/ghosts/parts');
const FOLDER = join(ROOT, 'supabase/storage/ghost-parts');
const BASE_MODEL = join(PARTS_ASSETS, 'base.glb');
const EYES = JSON.parse(readFileSync(join(ROOT, 'apps/mobile/assets/ghosts/eyes.json'), 'utf8')).dressed;
const CAMERA_TS = readFileSync(join(ROOT, 'apps/mobile/components/ghost/camera.ts'), 'utf8');
const num = (name) => Number(new RegExp(`${name}:\\s*([\\d.]+)`).exec(CAMERA_TS)?.[1]);
const CAMERA = { y: num('y'), distance: num('distance'), fov: num('fov') };
const GHOST_HEIGHT = Number(/GHOST_HEIGHT = ([\d.]+)/.exec(CAMERA_TS)?.[1]);
if (![CAMERA.y, CAMERA.distance, CAMERA.fov, GHOST_HEIGHT].every(Number.isFinite)) throw new Error('camera.ts: could not read the camera');

/** The base's height in the pictures, as the six ghosts' pictures. */
const HEIGHT = 256;
/** Drawn this many times bigger, then shrunk: smooth edges without the GPU's own antialiasing. */
const SUPERSAMPLE = 4;
const TIMEOUT = 120_000;
// How the six ghosts' pictures look, so a dressed ghost sits beside them in a list: turned a little to its left, the
// colours deeper than live (no tone mapping, the studio room and the sky light dimmer). Found by drawing
// secretaria.glb this way and measuring it against secretaria.png (2026-12-25: RMSE 0.10, against 0.18 with the live
// scene's own light, which looks paler).
const LOOK = { yaw: -0.25, room: 0.35, sky: 0.3 };

const PAGE = `<!doctype html><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const { CAMERA, GHOST_HEIGHT, HEIGHT, SUPERSAMPLE, EYES, LOOK } = ${JSON.stringify({ CAMERA, GHOST_HEIGHT, HEIGHT, SUPERSAMPLE, EYES, LOOK })};
// The base fills about 44% of the camera's height; drawn so it is about HEIGHT × SUPERSAMPLE pixels high.
const SIZE = Math.round((HEIGHT * SUPERSAMPLE) / (GHOST_HEIGHT / (2 * CAMERA.distance * Math.tan((CAMERA.fov * Math.PI) / 360))));
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
renderer.setSize(SIZE, SIZE);
renderer.setClearColor(0x000000, 0);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.25).texture; // StudioLight
scene.environmentIntensity = LOOK.room;
scene.add(new THREE.HemisphereLight('#FFFFFF', '#C9C2E8', LOOK.sky));
const sun = new THREE.DirectionalLight('#FFFFFF', 1.2);
sun.position.set(-2.5, 4, 3);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 100);
camera.position.set(0, CAMERA.y, CAMERA.distance);
camera.lookAt(0, 0, 0); // as @react-three/fiber's default camera
const ghost = new THREE.Group();
ghost.scale.setScalar(GHOST_HEIGHT);
ghost.position.y = -1.04 + 0.04; // GhostScene's FLOOR and the model's lift
ghost.rotation.y = LOOK.yaw;
scene.add(ghost);

// lib/team/modelSpace.ts: every mesh in the model's own space, quantized attributes made plain floats first.
function toFloats(a) {
  const out = new Float32Array(a.count * a.itemSize);
  const get = [a.getX, a.getY, a.getZ, a.getW];
  for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = get[c].call(a, i);
  return new THREE.BufferAttribute(out, a.itemSize);
}
async function load(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const meshes = [];
  gltf.scene.traverse((o) => o.isMesh && meshes.push(o));
  const group = new THREE.Group();
  for (const m of meshes) {
    for (const [name, a] of Object.entries(m.geometry.attributes)) {
      if (!(a.isBufferAttribute && a.array instanceof Float32Array && !a.normalized)) m.geometry.setAttribute(name, toFloats(a));
    }
    m.geometry.applyMatrix4(m.matrixWorld);
    m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
    group.add(m);
  }
  return group;
}

// Smiling eyes: the dark of each eye's lower part painted with the body's colour round it (eyes.json's lid), leaving
// the eye's top as an upturned crescent.
function smiling(material) {
  const m = material.clone();
  const v = (e) => new THREE.Vector3(...e.center);
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uEyeC = { value: EYES.map(v) };
    shader.uniforms.uEyeR = { value: EYES.map((e) => new THREE.Vector2(...e.radius)) };
    shader.uniforms.uLid = { value: EYES.map((e) => new THREE.Vector3(...e.lid.map(lin))) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\\nvObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\\nuniform vec3 uEyeC[2];\\nuniform vec2 uEyeR[2];\\nuniform vec3 uLid[2];\\nvarying vec3 vObj;')
      .replace('#include <map_fragment>', \`#include <map_fragment>
        for (int i = 0; i < 2; i++) {
          vec2 d = (vObj.xy - uEyeC[i].xy) / uEyeR[i];
          float top = sqrt(max(1.0 - d.x * d.x, 0.0));
          float dark = dot(texture2D(map, vMapUv).rgb, vec3(0.3, 0.59, 0.11));
          if (abs(d.x) < 1.6 && d.y < 0.2 * top - 0.1 && d.y > -2.0 && vObj.z > uEyeC[i].z - 0.08 && dark < 0.12) diffuseColor.rgb = uLid[i] * diffuse;
        }\`);
  };
  m.customProgramCacheKey = () => 'smiling';
  return m;
}

/** What is drawn, as a canvas of SIZE × SIZE. */
function draw() {
  renderer.render(scene, camera);
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  c.getContext('2d').drawImage(renderer.domElement, 0, 0);
  return c;
}
function box(canvas) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, SIZE, SIZE);
  let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (data[(y * SIZE + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

let frame = null; // the base's box in the big drawing, and how much it shrinks
/** A layer cropped to its pixels, in the base's frame: its box there and its PNG. */
function crop(canvas) {
  const b = box(canvas);
  if (!b) return null;
  const k = frame.k;
  const x = Math.floor((b.x0 - frame.x0) * k), y = Math.floor((b.y0 - frame.y0) * k);
  const w = Math.ceil((b.x1 - frame.x0) * k) - x, h = Math.ceil((b.y1 - frame.y0) * k) - y;
  // Halved in steps, then the rest at once: each step averages, so no detail is lost to skipping.
  let src = canvas, sx = frame.x0 + x / k, sy = frame.y0 + y / k, sw = w / k, sh = h / k;
  while (sw / w >= 2) {
    const half = document.createElement('canvas');
    half.width = Math.ceil(sw / 2); half.height = Math.ceil(sh / 2);
    const g = half.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(src, sx, sy, sw, sh, 0, 0, sw / 2, sh / 2);
    src = half; sx = 0; sy = 0; sw /= 2; sh /= 2;
  }
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  return { box: [x, y, w, h], png: out.toDataURL('image/png').split(',')[1] };
}

const base = await load('/files/base.glb');
{
  ghost.add(base);
  const b = box(draw());
  frame = { x0: b.x0, y0: b.y0, k: HEIGHT / (b.y1 - b.y0) };
  ghost.remove(base);
}

window.stills = async (what) => {
  if (what === 'base') {
    ghost.add(base);
    const plain = crop(draw());
    const original = new Map();
    base.traverse((o) => { if (o.isMesh) { original.set(o, o.material); o.material = smiling(o.material); } });
    const happy = crop(draw());
    for (const [o, m] of original) o.material = m;
    ghost.remove(base);
    return { plain, happy };
  }
  const part = await load('/files/' + what);
  const hidden = base.clone();
  hidden.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.colorWrite = false; o.renderOrder = -1; } });
  ghost.add(hidden, part);
  const layer = crop(draw());
  ghost.remove(hidden, part);
  return layer;
};
window.ready = true;
</script>`;

function serve() {
  const types = { '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.html': 'text/html' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/') {
      res.setHeader('content-type', 'text/html');
      return res.end(PAGE);
    }
    const [dir, rest] = path.startsWith('/three/') ? [THREE_DIR, path.slice(7)] : path === '/files/base.glb' ? [PARTS_ASSETS, 'base.glb'] : [FOLDER, path.slice(7)];
    const file = resolve(dir, rest);
    if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, check) {
  const end = Date.now() + TIMEOUT;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > end) throw new Error(`Waited ${TIMEOUT / 1000} s for ${what}`);
    await sleep(100);
  }
}

/** A page in a browser of its own with software WebGL, driven over its debugging port (as e2e/covered-chat.mjs). */
async function openPage(url, work) {
  const found = [process.env.CHROMIUM, '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
  if (!found) throw new Error('No Chromium or Chrome here: say where it is with CHROMIUM=<path>');
  const profile = join(work, 'profile');
  const browser = spawn(
    found,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'],
    { stdio: 'ignore' },
  );
  const closed = new Promise((done) => browser.once('exit', done));
  const portFile = join(profile, 'DevToolsActivePort');
  await until('the browser to start', () => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'));
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, failed) => {
    socket.onopen = done;
    socket.onerror = () => failed(new Error('The browser took no connection'));
  });
  const waiting = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
    waiting.delete(id);
  };
  const send = (method, params = {}) =>
    new Promise((done) => {
      waiting.set(++last, done);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await send('Page.navigate', { url });
  await until('the page to draw', () => evaluate('window.ready === true').catch(() => false));
  const close = async () => {
    await send('Browser.close').catch(() => undefined);
    await closed;
  };
  return { evaluate, close };
}

const hash12 = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);

async function main() {
  const asked = process.argv.slice(2);
  if (!asked.length) throw new Error('usage: node scripts/ghost-stills.mjs base | <part.glb>...');
  const parts = asked.filter((a) => a !== 'base').map((a) => {
    const name = basename(a);
    if (resolve(FOLDER, name) !== resolve(a) && !existsSync(join(FOLDER, name))) throw new Error(`${a}: a part's model is a file of supabase/storage/ghost-parts/`);
    const part = /^([a-z0-9]+(?:-[a-z0-9]+)*)-[0-9a-f]{12}\.glb$/.exec(name)?.[1];
    if (!part) throw new Error(`${a}: not named <part>-<sha12>.glb`);
    return { part, model: name };
  });
  const work = mkdtempSync(join(tmpdir(), 'ghost-stills-'));
  const server = await serve();
  const page = await openPage(`http://127.0.0.1:${server.address().port}/`, work);
  try {
    if (asked.includes('base')) {
      const { plain, happy } = await page.evaluate("stills('base')");
      writeFileSync(join(PARTS_ASSETS, 'base.png'), Buffer.from(plain.png, 'base64'));
      writeFileSync(join(PARTS_ASSETS, 'base-happy.png'), Buffer.from(happy.png, 'base64'));
      if (plain.box[0] || plain.box[1] || plain.box[3] !== HEIGHT || happy.box.join() !== plain.box.join()) throw new Error(`the base's box is ${plain.box} / ${happy.box}`);
      writeFileSync(join(PARTS_ASSETS, 'stills.json'), `${JSON.stringify({ base: plain.box })}\n`);
      console.error(`base: ${plain.box[2]}×${plain.box[3]}, into apps/mobile/assets/ghosts/parts/base.png, base-happy.png and stills.json`);
    }
    for (const { part, model } of parts) {
      const layer = await page.evaluate(`stills(${JSON.stringify(model)})`);
      const bytes = layer && Buffer.from(layer.png, 'base64');
      const name = bytes && `${part}-${hash12(bytes)}.png`;
      for (const old of readdirSync(FOLDER)) if (old.endsWith('.png') && old !== name && old.replace(/-[0-9a-f]{12}\.png$/, '') === part) unlinkSync(join(FOLDER, old));
      if (!layer) {
        // Worn behind the body (a backpack): its picture is the bare base's, so it has none of its own.
        console.error(`${part}: nothing of it shows in the picture, so no layer`);
        console.log(`  ('${part}', null, null),`);
        continue;
      }
      writeFileSync(join(FOLDER, name), bytes);
      console.error(`${part}: ${layer.box.join(' ')}, ${bytes.length} bytes, ${name}`);
      console.log(`  ('${part}', '${name}', array[${layer.box.join(', ')}]),`);
    }
  } finally {
    await page.close();
    server.close();
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
