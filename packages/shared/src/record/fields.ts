import { madridMinute } from './porDecidir';

// The fields an agent's list files share, its trays (trays.ts) and its collections (collections.ts):
// Spanish keys, read tolerantly, each failure said in words the agent can act on. Pure, no I/O.

export type YamlMap = Record<string, unknown>;

export const isMap = (v: unknown): v is YamlMap => !!v && typeof v === 'object' && !Array.isArray(v);

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** An item's, an action's or a stage's id: unique in the file, stable across the agent's runs. */
export const ITEM_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** Text the agent wrote, trimmed; a number reads as its digits. */
export function text(v: unknown, field: string, max: number): string {
  if (v === undefined || v === null) throw new Error(`falta ${field}`);
  if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`${field} debe ser texto`);
  const s = String(v).trim();
  if (!s) throw new Error(`falta ${field}`);
  if (s.length > max) throw new Error(`${field} pasa de ${max} caracteres`);
  return s;
}

export const optText = (v: unknown, field: string, max: number): string | null => (v === undefined || v === null || v === '' ? null : text(v, field, max));

export function itemId(v: unknown, field: string): string {
  // A number would lose what it was written as (`007` reads 7, colliding with `7`): only text.
  if (typeof v === 'number') throw new Error(`${field} debe ser texto: si es solo números, escríbelo entre comillas`);
  const s = typeof v === 'string' ? v.trim() : '';
  if (!ITEM_ID.test(s)) throw new Error(`${field} debe ser minúsculas, números y guiones (como «asesmus-araba»)`);
  return s;
}

export function link(v: unknown, max: number): string | null {
  const s = optText(v, 'enlace', max);
  if (s === null) return null;
  if (!/^https?:\/\/\S+$/i.test(s)) throw new Error('enlace debe empezar por https://');
  return s;
}

export function tags(v: unknown, limits: { count: number; length: number }): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error('etiquetas debe ser una lista');
  if (v.length > limits.count) throw new Error(`etiquetas tiene más de ${limits.count}`);
  return v.map((t, i) => text(t, `etiquetas[${i}]`, limits.length));
}

/** The file's size in bytes, as the limits count it. */
export const bytes = (raw: string) => new TextEncoder().encode(raw).length;

/** A time Ghostaff writes into an agent's file: the minute, Madrid time, with its offset (`2026-12-09T18:02:00+01:00`). */
export function madridInstant(at: Date): string {
  const local = madridMinute(at).replace(' ', 'T');
  const minute = Math.floor(at.getTime() / 60_000) * 60_000;
  const offset = Math.round((Date.parse(`${local}:00Z`) - minute) / 60_000);
  const abs = Math.abs(offset);
  return `${local}:00${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}
