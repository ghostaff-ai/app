import { useFrame } from '@react-three/fiber';
import { Asset } from 'expo-asset';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { APPEARANCE_SLOTS, type AgentAppearance, type GhostPart, wornOf } from '@ghostaff/shared';
import eyesJson from '@/assets/ghosts/eyes.json';
import { GHOSTS, type GhostId } from '@/lib/team';
import { layoutName, NAME_TAG_PARTS, NAME_TAGS, type NameTagPart } from '@/lib/team/nameTag';
import { ghostPartsKnown, ghostPartsNow } from '@/lib/hooks/useGhostParts';
import { intoModelSpace } from '@/lib/team/modelSpace';
import { partModelUri } from '@/lib/team/partModel';
import { DRESSED_BASE_MODEL, NAME_LETTERS_MODEL } from '@/lib/team/parts';
import { usePalette, useScheme } from '@/lib/theme';
import { GHOST_HEIGHT, SPIN_DECAY } from './camera';
import { type SpinState, StudioLight } from './stage';

// One ghost, live: a solid model made by Tripo from Álvaro's pictures
// (assets/ghosts/, made light in the design pipeline). Being one piece, it comes
// alive as a whole, all in the shader: it sways like jelly (the top more than the
// hem, so what it holds sways with it), the hem ripples, the chest breathes, it
// squashes and stretches as it hops, and its painted eyes blink (found in the
// texture by the pipeline, eyes.json).
//
// A dressed ghost (agents.appearance, ghost-creator.md) is the base ghost and the parts it wears, each its own
// model made in the base's space: they load side by side at the origin and come alive the same way, so what it
// wears sways, breathes and ripples with it. The base is base.glb's ghost with its head made upright (assemble.py's
// STRAIGHTEN), so its eyes are eyes.json's `dressed`, not `base`.
// The base is bundled; each part is downloaded the first time it is worn (partModel.ts), and until it comes the
// ghost shows without it.
// A badge or a pocket carries the agent's name in real 3D letters (nameTag.ts), made in the same space, so they move
// with what they are written on.

// Below HEM (the model is 1 unit tall) a wave travels round the skirt, growing to
// the edge. One time and one breath shared by every ghost; each has its own blink.
const HEM = 0.32;
const time = { value: 0 };
const breath = { value: 0 };
const DARK = 0.03; // a texel darker than this (linear) inside an eye's box is the eye

type Eye = { center: [number, number, number]; radius: [number, number]; lid: [number, number, number] };
const EYES = eyesJson as unknown as Record<GhostId, Eye[] | undefined>;
const DRESSED_EYES = (eyesJson as unknown as { dressed: Eye[] }).dressed;
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function alive(material: THREE.MeshStandardMaterial, eyes: Eye[], blink: { value: number }) {
  const [a, b] = [eyes[0], eyes[1]];
  const v3 = (e: Eye | undefined, k: 'center' | 'lid') =>
    e ? new THREE.Vector3(...(k === 'lid' ? (e.lid.map(toLinear) as [number, number, number]) : e.center)) : new THREE.Vector3(0, -9, 0);
  // No eye (a part a ghost wears): a box far below it, never a zero size to divide by.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uBreath = breath;
    shader.uniforms.uBlink = blink;
    shader.uniforms.uEyeC = { value: [v3(a, 'center'), v3(b, 'center')] };
    shader.uniforms.uEyeR = { value: [new THREE.Vector2(...(a?.radius ?? [1, 1])), new THREE.Vector2(...(b?.radius ?? [1, 1]))] };
    shader.uniforms.uLid = { value: [v3(a, 'lid'), v3(b, 'lid')] };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uBreath;\nvarying vec3 vObj;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float bw = smoothstep(0.15, 0.4, position.y) * (1.0 - smoothstep(0.55, 0.8, position.y));
        transformed.xz *= 1.0 + uBreath * bw;
        vObj = position;
        float w = pow(clamp((${HEM.toFixed(2)} - position.y) / ${HEM.toFixed(2)}, 0.0, 1.0), 2.2);
        float a = atan(position.z, position.x);
        transformed.y += 0.017 * sin(a * 6.0 + uTime * 2.4) * w;
        transformed.xz *= 1.0 + 0.025 * sin(a * 6.0 + uTime * 2.4 + 1.2) * w;
        float h = clamp(position.y, 0.0, 1.0);
        h *= h;
        transformed.x += 0.035 * h * sin(uTime * 1.3);
        transformed.z += 0.02 * h * sin(uTime * 1.05 + 1.0);
        transformed.y -= 0.01 * h * (0.5 + 0.5 * sin(uTime * 2.6));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uBlink;
        uniform vec3 uEyeC[2];
        uniform vec2 uEyeR[2];
        uniform vec3 uLid[2];
        varying vec3 vObj;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        #ifdef USE_MAP
        if (uBlink > 0.0) {
          vec3 tex = texture2D(map, vMapUv).rgb;
          for (int i = 0; i < 2; i++) {
            vec2 d = (vObj.xy - uEyeC[i].xy) / uEyeR[i];
            // The lid comes down from the top of the eye; closed, a sliver stays.
            float edge = 1.0 - 1.75 * uBlink;
            if (abs(d.x) < 1.35 && d.y > edge - 0.3 * (1.0 - min(d.x * d.x, 1.0)) && d.y < 1.4 && vObj.z > uEyeC[i].z - 0.08
                && dot(tex, vec3(0.3, 0.59, 0.11)) < ${DARK}) {
              diffuseColor.rgb = uLid[i] * diffuse;
            }
          }
        }
        #endif`,
      );
  };
}

/** What is drawn: one of the six whole ghosts, or the base ghost dressed (its own blink, its own cache). */
type Look = { ghost: GhostId } | { dressed: AgentAppearance; name: string | null };
/** The worn parts that carry the name. */
const tagged = (a: AgentAppearance): NameTagPart[] => NAME_TAG_PARTS.filter((p) => APPEARANCE_SLOTS.some((s) => a.parts[s] === p));
const isTagged = (part: string): part is NameTagPart => (NAME_TAG_PARTS as readonly string[]).includes(part);
const lookKey = (l: Look) =>
  'ghost' in l
    ? l.ghost
    : `dressed:${APPEARANCE_SLOTS.map((s) => l.dressed.parts[s] ?? '').join(',')}${tagged(l.dressed).length ? `:${l.name ?? ''}` : ''}`;

const blinks = new Map<string, { value: number }>();
const blinkOf = (key: string) => blinks.get(key) ?? blinks.set(key, { value: 0 }).get(key)!;

// The models are 1 unit tall, standing on 0; on stage they are GHOST_HEIGHT tall, on FLOOR.
const FLOOR = -1.04;

// Plain glTF, no Draco: a phone app has no WebAssembly to run the decoder, and
// the pure-JS one takes seconds and freezes the screen. The models are cut to
// about 60,000 triangles instead, 2 to 3 MB each (2026-11-17).
const loader = new GLTFLoader();

// One model, ready to come alive: every mesh in the model's own space, so the chest swells the same on the body and
// on what is pinned to it. Kept as a template; each scene draws a clone (sharing its geometry and materials), since
// one object can be in only one scene and the same ghost may be on two screens of the stack at once.
const cache = new Map<string, Promise<THREE.Group>>();
/** The models loaded already, by key: what a look can show at once while the rest comes. */
const ready = new Map<string, THREE.Group>();
const bundled = (model: number) => async () => {
  const asset = Asset.fromModule(model);
  await asset.downloadAsync();
  return asset.localUri ?? asset.uri;
};
function load(key: string, uri: () => Promise<string>, eyes: Eye[], blink: { value: number }) {
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const gltf = await loader.loadAsync(await uri());
      gltf.scene.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) meshes.push(o);
      });
      const group = new THREE.Group();
      for (const o of meshes) {
        intoModelSpace(o);
        group.add(o);
        alive(o.material as THREE.MeshStandardMaterial, eyes, blink);
      }
      ready.set(key, group);
      return group;
    })();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p;
}

const DRESSED_BLINK = 'dressed';

// The letters, one geometry per character in the glyph's own space (size 1, baseline on y = 0, facing +Z), and one
// ink per spot; loaded once.
let letters: Promise<Map<string, THREE.BufferGeometry>> | null = null;
function loadLetters() {
  if (!letters) {
    letters = (async () => {
      const asset = Asset.fromModule(NAME_LETTERS_MODEL);
      await asset.downloadAsync();
      const gltf = await loader.loadAsync(asset.localUri ?? asset.uri);
      gltf.scene.updateMatrixWorld(true);
      const glyphs = new Map<string, THREE.BufferGeometry>();
      gltf.scene.traverse((o) => {
        const code = /^glyph-(\d+)$/.exec(o.name)?.[1];
        if (!(o instanceof THREE.Mesh) || !code) return;
        const g = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
        // Flat letters: shipped without normals, every one faces +Z.
        const n = g.getAttribute('position').count;
        g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
        glyphs.set(String.fromCodePoint(Number(code)), g);
      });
      return glyphs;
    })();
    letters.catch(() => {
      letters = null;
    });
  }
  return letters;
}

const inks = new Map<NameTagPart, THREE.MeshStandardMaterial>();
function inkOf(part: NameTagPart) {
  let m = inks.get(part);
  if (!m) {
    const [r, g, b] = NAME_TAGS.spots[part].color;
    // Linear values, as letters.py gives them; a little in front of the card in depth too, so it never flickers.
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, b), roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    alive(m, [], blinkOf(DRESSED_BLINK));
    inks.set(part, m);
  }
  return m;
}

/** The name on one part, as one mesh in the model's space; null when there is nothing to write. */
async function nameTag(part: NameTagPart, name: string | null): Promise<THREE.Mesh | null> {
  const spot = NAME_TAGS.spots[part];
  const layout = layoutName(name, spot);
  if (!layout) return null;
  const glyphs = await loadLetters();
  const place = new THREE.Matrix4().makeBasis(new THREE.Vector3(...spot.right), new THREE.Vector3(...spot.up), new THREE.Vector3(...spot.normal));
  place.setPosition(...spot.center);
  const pieces = layout.glyphs.flatMap((g) => {
    const glyph = glyphs.get(g.char);
    if (!glyph) return [];
    const at = new THREE.Matrix4().makeTranslation(g.x, g.y, 0).scale(new THREE.Vector3(layout.size, layout.size, layout.size));
    return [glyph.clone().applyMatrix4(place.clone().multiply(at))];
  });
  if (!pieces.length) return null;
  const merged = mergeGeometries(pieces);
  if (!merged) throw new Error(`the letters of ${part}'s name could not be merged`);
  return new THREE.Mesh(merged, inkOf(part));
}

/** A look put together, and what of it couldn't come (said to the person, never only logged). */
type Built = { group: THREE.Group; missing: string[] };
const partKey = (p: GhostPart) => `part:${p.model}`;
const loadPart = (p: GhostPart) => load(partKey(p), () => partModelUri(p), [], blinkOf(DRESSED_BLINK));

/**
 * The look's models, put together: a whole ghost, or the base and each part it wears. `now` puts together only what
 * is loaded already (the base is bundled), to show while the rest downloads. A part that fails is left off and named
 * in `missing`; the list of parts failing leaves the base on its own.
 */
async function build(look: Look, now = false): Promise<Built> {
  if ('ghost' in look) {
    const ghost = await load(`ghost:${look.ghost}`, bundled(GHOSTS[look.ghost].model), EYES[look.ghost] ?? [], blinkOf(look.ghost));
    return { group: ghost.clone(), missing: [] };
  }
  const base = load('dressed:base', bundled(DRESSED_BASE_MODEL), DRESSED_EYES, blinkOf(DRESSED_BLINK));
  const missing: string[] = [];
  const known = now
    ? (ghostPartsKnown() ?? [])
    : await ghostPartsNow(APPEARANCE_SLOTS.flatMap((s) => look.dressed.parts[s] ?? [])).catch((e) => {
        console.warn('[ghost] could not read the parts there are', e);
        missing.push('las partes');
        return [] as GhostPart[];
      });
  const worn = wornOf(look.dressed, known).map((w) => w.part);
  const parts = await Promise.all(
    worn.map(async (part) => {
      if (now) return ready.get(partKey(part)) ?? null;
      try {
        return await loadPart(part);
      } catch (e) {
        console.warn('[ghost] could not load part', part.part, e);
        missing.push(part.name.toLowerCase());
        return null;
      }
    }),
  );
  // A name only on a part that is there, never floating where a badge failed to come.
  const names = await Promise.all(
    worn
      .filter((part, i) => parts[i] && isTagged(part.part))
      .map((part) =>
        nameTag(part.part as NameTagPart, look.name).catch((e) => {
          console.warn('[ghost] could not write the name on', part.part, e);
          return null;
        }),
      ),
  );
  const group = new THREE.Group();
  group.add((await base).clone());
  for (const part of parts) if (part) group.add(part.clone());
  for (const name of names) if (name) group.add(name);
  return { group, missing };
}

/** Whether every part a look wears is loaded already, so there is nothing to show while the rest comes. */
function whole(look: Look): boolean {
  if ('ghost' in look) return true;
  const known = ghostPartsKnown();
  return known !== undefined && wornOf(look.dressed, known).every((w) => ready.has(partKey(w.part)));
}

/** What couldn't come, in words, for the person looking at it. */
export const missingWords = (missing: string[]) =>
  missing.length ? `No ha llegado: ${missing.join(', ')}. Revisa la conexión y vuelve a abrirlo.` : null;

// The halo behind the ghost on Hoy (app-design.md, decision 21): soft spots of
// the ghost's own lilac, teal and pink. By day a faint tint on the page; after
// dark they add up to a glow, the night studio's ghost. One soft round texture,
// built in code so it works the same on phones, tinted per spot.
let glow: THREE.DataTexture | null = null;
function glowTexture() {
  if (glow) return glow;
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.min(1, Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2));
      const a = (1 - d) * (1 - d);
      data.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4);
    }
  glow = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  glow.magFilter = THREE.LinearFilter;
  glow.needsUpdate = true;
  return glow;
}

const HALO: Record<'light' | 'dark', { color: string; x: number; y: number; size: number; opacity: number }[]> = {
  light: [
    { color: '#8C6EFF', x: -0.55, y: 0.25, size: 3.4, opacity: 0.32 },
    { color: '#50C8DC', x: 0.65, y: 0.5, size: 3.0, opacity: 0.26 },
    { color: '#FF78C8', x: 0.2, y: -0.45, size: 2.8, opacity: 0.2 },
  ],
  dark: [
    { color: '#7A5CFF', x: 0, y: 0.05, size: 4.2, opacity: 0.55 },
    { color: '#3FB6CC', x: 0.5, y: 0.45, size: 2.6, opacity: 0.22 },
    { color: '#E060B0', x: -0.45, y: -0.35, size: 2.4, opacity: 0.18 },
  ],
};

function Halo() {
  const scheme = useScheme();
  const map = glowTexture();
  return (
    <group position={[0, FLOOR + GHOST_HEIGHT * 0.55, -1.2]}>
      {HALO[scheme].map((h) => (
        <mesh key={`${scheme}${h.color}`} position={[h.x, h.y, 0]}>
          <planeGeometry args={[h.size, h.size]} />
          <meshBasicMaterial
            map={map}
            color={h.color}
            transparent
            opacity={h.opacity}
            depthWrite={false}
            blending={scheme === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending}
          />
        </mesh>
      ))}
    </group>
  );
}

export function GhostScene({
  spin,
  ghost,
  appearance = null,
  name = null,
  halo = false,
  onMissing,
  onDrawn,
}: {
  spin: React.RefObject<SpinState>;
  ghost: GhostId;
  /** How it is dressed; null draws `ghost` whole, as before. */
  appearance?: AgentAppearance | null;
  /** The agent's name, written on a badge or pocket it wears. */
  name?: string | null;
  halo?: boolean;
  /** Told what of a dressed look couldn't come, in words, or null once it all has. */
  onMissing?: (words: string | null) => void;
  /** Told when there is a ghost to see on the stage, and when there is none again. */
  onDrawn?: (drawn: boolean) => void;
}) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const stretch = useRef<THREE.Group>(null);
  const stage = usePalette().surface; // the page's own colour, so the ghost sits on the page, light or dark
  const [scene, setScene] = useState<THREE.Group | null>(null);
  const blinkAt = useRef(-9);
  const nextBlink = useRef(1.5);

  const look: Look = appearance ? { dressed: appearance, name } : { ghost };
  const key = lookKey(look);
  const blink = appearance ? DRESSED_BLINK : ghost;
  // The look, read once per key: a new appearance object with the same parts loads nothing again.
  const lookRef = useRef(look);
  lookRef.current = look;

  const onMissingRef = useRef(onMissing);
  onMissingRef.current = onMissing;

  useEffect(() => {
    let live = true;
    const look = lookRef.current;
    const failed = (e: unknown) => {
      console.warn('[ghost] could not load', key, e);
      if (!live) return;
      // Not the previous look standing in for this one: nothing, as before it loaded.
      setScene(null);
      onMissingRef.current?.('No se ha podido dibujar. Revisa la conexión y vuelve a abrirlo.');
    };
    void (async () => {
      // What is loaded already shows at once (the bare base, the parts worn before); the rest joins as it comes.
      if (!whole(look)) {
        const first = await build(look, true);
        if (!live) return;
        setScene(first.group);
      }
      const all = await build(look);
      if (!live) return;
      setScene(all.group);
      onMissingRef.current?.(missingWords(all.missing));
    })().catch(failed);
    return () => {
      live = false;
    };
  }, [key]);

  const drawn = scene !== null;
  useEffect(() => {
    onDrawn?.(drawn);
  }, [drawn, onDrawn]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    time.value = t;
    breath.value = 0.022 * Math.sin(t * 1.5);
    const s = spin.current;
    if (!s || !root.current || !body.current || !shadow.current) return;
    if (!s.dragging) {
      if (Math.abs(s.velocity) > 0.3) {
        s.yaw += s.velocity * delta;
        s.velocity *= Math.exp(-SPIN_DECAY * delta);
      } else {
        s.velocity = 0;
        const home = Math.round(s.yaw / (Math.PI * 2)) * Math.PI * 2 + Math.sin(t * 0.5) * 0.18;
        s.yaw += (home - s.yaw) * (1 - Math.exp(-2.2 * delta));
      }
    }
    // A hop: crouch, spring up stretched, land squashed (scaled from the floor).
    let hop = 0;
    let squash = 0;
    if (s.hopAt === 'now') s.hopAt = t;
    if (s.hopAt !== null) {
      const p = (t - s.hopAt) / 0.75;
      if (p >= 1) s.hopAt = null;
      else if (p < 0.18) squash = -0.09 * Math.sin((Math.PI * p) / 0.18);
      else if (p < 0.82) {
        const q = (p - 0.18) / 0.64;
        hop = Math.sin(Math.PI * q) * 0.32;
        squash = 0.07 * Math.cos(Math.PI * q);
      } else squash = -0.06 * Math.sin((Math.PI * (p - 0.82)) / 0.18);
    }
    // A slight bob, and a blink every few seconds (sometimes two).
    squash += Math.sin(t * 2.6) * 0.012;
    if (t > nextBlink.current) {
      blinkAt.current = t;
      nextBlink.current = t + (Math.random() < 0.2 ? 0.3 : 2.2 + Math.random() * 3);
    }
    const q = (t - blinkAt.current) / 0.18;
    blinkOf(blink).value = q >= 0 && q < 1 ? Math.sin(Math.PI * q) : 0;
    if (stretch.current) stretch.current.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
    const float = Math.sin(t * 1.6) * 0.08;
    root.current.rotation.y = s.yaw;
    body.current.position.y = float + hop;
    body.current.rotation.z = Math.sin(t * 1.1) * 0.04;
    body.current.rotation.x = Math.sin(t * 0.8) * 0.03;
    const k = 1 - (float + hop) * 0.6;
    shadow.current.scale.set(k, k, k);
    (shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.14 * k;
  });

  return (
    <>
      <color attach="background" args={[stage]} />
      <StudioLight />
      {halo ? <Halo /> : null}
      <hemisphereLight args={['#FFFFFF', '#C9C2E8', 0.6]} />
      <directionalLight position={[-2.5, 4, 3]} intensity={1.2} />
      <mesh ref={shadow} rotation-x={-Math.PI / 2} position-y={FLOOR}>
        <circleGeometry args={[0.95, 48]} />
        <meshBasicMaterial color="#5B4A9A" transparent opacity={0.14} depthWrite={false} />
      </mesh>
      <group ref={root}>
        <group ref={body}>
          <group ref={stretch} position-y={FLOOR}>
            {scene && <primitive object={scene} scale={GHOST_HEIGHT} position-y={0.04} />}
          </group>
        </group>
      </group>
    </>
  );
}
