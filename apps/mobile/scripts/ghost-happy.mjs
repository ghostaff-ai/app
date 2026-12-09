// Writes assets/ghosts/<id>-happy.png from each ghost's picture: the same ghost with
// smiling eyes, for the answered card's ghost (components/ghost/GlowingGhost.tsx,
// app-design.md decision 26). Run it after a ghost's picture changes:
//   node apps/mobile/scripts/ghost-happy.mjs
//
// An eye is a dark, upright blob in the top half of the picture. Its lower part,
// under an arc, is painted over with the body around it (each pixel the mean of
// its neighbours, repeated until it settles, so the body's gradient carries
// through), leaving the upturned crescent of a smiling eye. A picture without
// exactly two eyes fails here, not in the app.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '../assets/ghosts');
const DARK = 40; // luma out of 255
/** How far down the eye the arc's top sits, as a share of its height. */
const ARC_TOP = 0.3;
/** How far round the eye the paint reaches, past the dark: the light rim around it goes too. */
const RIM = 3;

function eyesOf(png) {
  const { width: W, height: H, data } = png;
  const luma = (i) => 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
  const dark = (x, y) => data[(y * W + x) * 4 + 3] > 200 && luma((y * W + x) * 4) < DARK;
  const seen = new Uint8Array(W * H);
  const eyes = [];
  for (let y0 = 0; y0 < H / 2; y0++)
    for (let x0 = 0; x0 < W; x0++) {
      if (seen[y0 * W + x0] || !dark(x0, y0)) continue;
      const stack = [[x0, y0]];
      const pixels = [];
      seen[y0 * W + x0] = 1;
      while (stack.length) {
        const [x, y] = stack.pop();
        pixels.push([x, y]);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H / 2 || seen[ny * W + nx] || !dark(nx, ny)) continue;
          seen[ny * W + nx] = 1;
          stack.push([nx, ny]);
        }
      }
      const xs = pixels.map((p) => p[0]);
      const ys = pixels.map((p) => p[1]);
      const box = { minx: Math.min(...xs), maxx: Math.max(...xs), miny: Math.min(...ys), maxy: Math.max(...ys) };
      const [w, h] = [box.maxx - box.minx + 1, box.maxy - box.miny + 1];
      // An eye: a few hundred pixels, taller than wide (headphones and props are wider or bigger).
      if (pixels.length > 150 && pixels.length < 1000 && h > w * 1.3) eyes.push({ ...box, w, h, pixels });
    }
  return eyes;
}

function smile(file) {
  const png = pngjs.PNG.sync.read(readFileSync(join(dir, file)));
  const { width: W, data } = png;
  const eyes = eyesOf(png);
  if (eyes.length !== 2) throw new Error(`${file}: found ${eyes.length} eyes, expected 2`);

  const f = Float32Array.from(data);
  for (const e of eyes) {
    // The eye and its rim, as the body would be without them: Jacobi iterations of Laplace's equation,
    // in floats, started from the mean of the pixels around them so they settle fast.
    const region = new Set(e.pixels.map(([x, y]) => y * W + x));
    for (let i = 0; i < RIM; i++)
      for (const k of [...region]) for (const d of [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]) region.add(k + d);
    const ks = [...region];
    const edge = [0, 0, 0];
    let n = 0;
    for (const k of ks)
      for (const d of [1, -1, W, -W])
        if (!region.has(k + d)) {
          for (let c = 0; c < 3; c++) edge[c] += data[(k + d) * 4 + c];
          n++;
        }
    for (const k of ks) for (let c = 0; c < 3; c++) f[k * 4 + c] = edge[c] / n;
    for (let it = 0; it < 2000; it++)
      for (const k of ks)
        for (let c = 0; c < 3; c++) f[k * 4 + c] = (f[(k - 1) * 4 + c] + f[(k + 1) * 4 + c] + f[(k - W) * 4 + c] + f[(k + W) * 4 + c]) / 4;

    // Under the arc (a half circle as wide as the eye, its top at ARC_TOP), that body; above it, the
    // eye as it was. A pixel the arc crosses takes a share of each.
    const r = e.w / 2;
    const cx = (e.minx + e.maxx) / 2;
    const top = e.miny + ARC_TOP * e.h;
    const arc = (x) => top + r - Math.sqrt(Math.max(0, r * r - (x - cx) ** 2));
    for (const k of ks) {
      const [x, y] = [k % W, Math.floor(k / W)];
      const body = Math.min(1, Math.max(0, y - arc(x) + 0.5));
      for (let c = 0; c < 3; c++) data[k * 4 + c] = Math.round(data[k * 4 + c] * (1 - body) + f[k * 4 + c] * body);
    }
  }

  writeFileSync(join(dir, file.replace(/\.png$/, '-happy.png')), pngjs.PNG.sync.write(png));
}

const files = readdirSync(dir).filter((f) => f.endsWith('.png') && !f.endsWith('-happy.png'));
for (const f of files) smile(f);
console.log(`smiling: ${files.join(', ')}`);
