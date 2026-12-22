// The worn parts as the app downloads them (supabase/storage/ghost-parts/, squeezed by scripts/ghost-parts.sh), read
// by three's own GLTFLoader as GhostScene reads them and put in the model's space: each lands where the part was
// made, on the base ghost. The badge is checked against its size and place before squeezing (its name is written on
// it by name-tags.json, so it must not move).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { intoModelSpace } from '@/lib/team/modelSpace';

const FOLDER = join(__dirname, '../../../supabase/storage/ghost-parts');

/** The GLB without its pictures: they aren't needed to place it, and there is no image decoder here. */
function withoutPictures(glb: Buffer): ArrayBuffer {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials ?? []) {
    for (const k of Object.keys(m)) if (k.endsWith('Texture')) delete m[k];
    for (const k of Object.keys(m.pbrMetallicRoughness ?? {})) if (k.endsWith('Texture')) delete m.pbrMetallicRoughness[k];
  }
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (text.length % 4)) % 4);
  const head = Buffer.alloc(20);
  const rest = glb.subarray(20 + jsonLength);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.write('JSON', 16);
  const out = Buffer.concat([head, Buffer.from(text, 'utf8'), rest]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

async function modelSpaceBox(file: string) {
  const gltf = await new GLTFLoader().parseAsync(withoutPictures(readFileSync(join(FOLDER, file))), '');
  gltf.scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    intoModelSpace(o);
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox!);
  });
  return box;
}

describe('the worn parts as downloaded', () => {
  const files = readdirSync(FOLDER).filter((f) => f.endsWith('.glb'));

  it('are each named after a part and its content', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(f).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*-[0-9a-f]{12}\.glb$/);
  });

  it('put the badge where it was made, to a tenth of a millimetre of a 1-unit ghost', async () => {
    const box = await modelSpaceBox(files.find((f) => f.startsWith('badge-'))!);
    const round = (v: THREE.Vector3) => v.toArray().map((x) => +x.toFixed(3));
    expect(round(box.min)).toEqual([-0.256, 0.37, -0.259]);
    expect(round(box.max)).toEqual([0.262, 0.612, 0.272]);
  });

  // A tall hat is a quarter of the ghost: the party hat's tip is at 1.24. GhostViewer's frame shows up to about 1.6 of
  // a 1-unit ghost (at its closest, the onboarding's zoom 1.1), so 1.3 still keeps every part in view.
  it('each sit on the base ghost, no higher than a tall hat above its 1-unit height', async () => {
    for (const f of files) {
      const box = await modelSpaceBox(f);
      expect([f, box.min.y >= 0 && box.max.y <= 1.3 && box.max.x - box.min.x > 0.05]).toEqual([f, true]);
    }
  });
});
