import type { Scheme } from './palette';

// What a chat's background can be (docs/decisions/chat-wallpapers.md): a drawing in a colour, both made here, or a
// photo of the person's. Every colour has a light and a dark version, which follow the phone's setting. Words never go
// straight on it but on a pill (`chip`), held to WCAG AA over all of these and over any photo (contrast.test.ts).

export const DRAWINGS = [
  { id: 'liso', name: 'Liso' },
  { id: 'degradado', name: 'Degradado' },
  { id: 'fantasmas', name: 'Fantasmas' },
  { id: 'ondas', name: 'Ondas' },
  { id: 'estrellas', name: 'Estrellas' },
] as const;
export type Drawing = (typeof DRAWINGS)[number]['id'];

export interface Tones {
  /** Behind everything. */
  ground: string;
  /** The lines of a drawing. */
  stroke: string;
  /** From the top, its deepest, to the bottom, where the last messages are. */
  gradient: readonly [string, string, string];
}

export const COLOURS = [
  {
    id: 'gris',
    name: 'Gris',
    light: { ground: '#F3F3F7', stroke: '#DFDEE9', gradient: ['#E6E6EE', '#F1F1F6', '#F9F9FC'] },
    dark: { ground: '#0C0D13', stroke: '#1E202B', gradient: ['#1C1E29', '#12131B', '#0C0D13'] },
  },
  {
    id: 'lavanda',
    name: 'Lavanda',
    light: { ground: '#ECEAF3', stroke: '#D6D2E6', gradient: ['#E8E5F4', '#F0EEF8', '#F7F6FB'] },
    dark: { ground: '#14121F', stroke: '#262240', gradient: ['#1B1830', '#12121D', '#0C0D13'] },
  },
  {
    id: 'azul',
    name: 'Azul',
    light: { ground: '#E2ECF8', stroke: '#C3D5E9', gradient: ['#D2E2F4', '#E6EFF9', '#F3F7FC'] },
    dark: { ground: '#0E1620', stroke: '#1B2A3C', gradient: ['#17283B', '#101923', '#090F15'] },
  },
  {
    id: 'turquesa',
    name: 'Turquesa',
    light: { ground: '#E6F4F5', stroke: '#C9E2E3', gradient: ['#D7EEEF', '#E9F6F6', '#F4FAFB'] },
    dark: { ground: '#0E2020', stroke: '#1A3C3D', gradient: ['#163A3C', '#0F2324', '#091515'] },
  },
  {
    id: 'verde',
    name: 'Verde',
    light: { ground: '#E7F3E9', stroke: '#CCE0CF', gradient: ['#DAECDC', '#EBF5EC', '#F5FAF6'] },
    dark: { ground: '#111D13', stroke: '#203723', gradient: ['#1C361F', '#132015', '#0B130C'] },
  },
  {
    id: 'arena',
    name: 'Arena',
    light: { ground: '#F6F1E5', stroke: '#E5DCC8', gradient: ['#F0E8D5', '#F7F3E8', '#FBF9F4'] },
    dark: { ground: '#1C1911', stroke: '#363021', gradient: ['#352E1D', '#201C13', '#13110C'] },
  },
  {
    id: 'melocoton',
    name: 'Melocotón',
    light: { ground: '#F9E9E1', stroke: '#EACFC2', gradient: ['#F5DDD0', '#FAECE6', '#FCF6F2'] },
    dark: { ground: '#1E1510', stroke: '#38271E', gradient: ['#37241A', '#211712', '#140E0B'] },
  },
  {
    id: 'rosa',
    name: 'Rosa',
    light: { ground: '#F8E3EA', stroke: '#E8C4D0', gradient: ['#F3D3DE', '#F9E7ED', '#FCF3F6'] },
    dark: { ground: '#1E1015', stroke: '#381E27', gradient: ['#371A24', '#211217', '#140B0E'] },
  },
] as const satisfies ReadonlyArray<{ id: string; name: string } & Record<Scheme, Tones>>;
export type Colour = (typeof COLOURS)[number]['id'];

/** How much black goes over a photo, step by step. */
export const DIMS = [
  { name: 'Nada', opacity: 0 },
  { name: 'Poco', opacity: 0.2 },
  { name: 'Medio', opacity: 0.4 },
  { name: 'Mucho', opacity: 0.6 },
] as const;

export interface Wallpaper {
  drawing: Drawing;
  colour: Colour;
  /** Over the drawing, which is what shows if its file is gone: the name it is kept under and its step of DIMS. */
  photo?: { name: string; dim: number };
}

/** Everyone's until they choose: the plain grey of the rest of the app. */
export const DEFAULT_WALLPAPER: Wallpaper = { drawing: 'liso', colour: 'gris' };

export const tonesOf = (colour: Colour, scheme: Scheme): Tones => (COLOURS.find((c) => c.id === colour) ?? COLOURS[0])[scheme];

/** In words: «Liso, gris», «Tu foto». */
export function wallpaperName(w: Wallpaper): string {
  if (w.photo) return 'Tu foto';
  const drawing = DRAWINGS.find((d) => d.id === w.drawing)?.name ?? '';
  const colour = COLOURS.find((c) => c.id === w.colour)?.name ?? '';
  return `${drawing}, ${colour.toLowerCase()}`;
}

/** What the device kept, or null when this version can't draw it. */
export function parseWallpaper(raw: string | null): Wallpaper | null {
  if (!raw) return null;
  let kept: Partial<Wallpaper> | null;
  try {
    kept = JSON.parse(raw) as Partial<Wallpaper> | null;
  } catch {
    return null;
  }
  const drawing = DRAWINGS.find((d) => d.id === kept?.drawing)?.id;
  const colour = COLOURS.find((c) => c.id === kept?.colour)?.id;
  if (!drawing || !colour) return null;
  const photo = kept?.photo;
  if (typeof photo?.name !== 'string' || !DIMS[photo.dim]) return { drawing, colour };
  return { drawing, colour, photo: { name: photo.name, dim: photo.dim } };
}
