// «Lo que aún no sabe» (docs/plans/ongoing/agent-memory.md, decision 18): the key things this organisation's team
// should know, picked and kept by the main agent, each known (with the record's files that cover it) or not yet. It
// is one file of the organisation's memory, so every agent reads it with the rest and git keeps its history; the
// engine writes it whole with the main agent's `guardar_claves` (apps/engine/src/keyKnowledge.ts), and the app draws
// the ring «Sabe X de Y cosas clave» from it. No fixed checklist: the items are the main agent's.
//
//   # Lo que hay que saber de la empresa
//
//   Revisado: 2026-12-17
//   Último cambio: Añadí «Cómo facturáis» al ver facturas en el correo.
//
//   ## Cómo facturáis
//   Por qué: Sin saberlo, Finanzas no puede cuadrar el mes.
//   Estado: falta
//
//   ## Quiénes son los clientes
//   Por qué: Casi todo lo que se escribe va a ellos.
//   Estado: sabe
//   Archivos: memoria/empresa/clientes.md, ventas/clientes.csv
//
// The reader is tolerant: a line it doesn't know is skipped, and an item without a title or a state is left out, so a
// hand edit never breaks the screen. The writer is the only shape the engine commits.

import { COMPANY_MEMORY_DIR } from '../memory';

/** The file inside the organisation's memory, and its path in the record. */
export const KEY_KNOWLEDGE_FILE = 'lo-que-hay-que-saber.md';
export const KEY_KNOWLEDGE_PATH = `${COMPANY_MEMORY_DIR}/${KEY_KNOWLEDGE_FILE}`;

/** At most this many key things: past it, the ring stops meaning anything. */
export const KEY_ITEMS_MAX = 15;
export const KEY_TITLE_MAX = 80;
export const KEY_REASON_MAX = 200;
export const KEY_CHANGE_MAX = 200;
/** Files that cover a known thing, at most. */
export const KEY_FILES_MAX = 5;

export interface KeyItem {
  title: string;
  /** Why the team needs it, in one sentence. */
  reason: string;
  known: boolean;
  /** Paths in the record; at least one when known, none when not. */
  files: string[];
}

export interface KeyKnowledge {
  /** The day the main agent last went over the list, YYYY-MM-DD; null when the file doesn't say. */
  reviewedOn: string | null;
  /** What the last review changed, in one sentence; null when it doesn't say. */
  lastChange: string | null;
  items: KeyItem[];
}

const TITLE = '# Lo que hay que saber de la empresa';
const REVIEWED = 'Revisado:';
const CHANGE = 'Último cambio:';
const REASON = 'Por qué:';
const STATE = 'Estado:';
const FILES = 'Archivos:';
const KNOWN = 'sabe';
const MISSING = 'falta';

/** One line of text: no line breaks, spaces folded, trimmed and cut by characters to `max`. */
export const oneLine = (s: string, max: number) => [...s.replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim();

const after = (line: string, label: string) => (line.toLocaleLowerCase('es').startsWith(label.toLocaleLowerCase('es')) ? line.slice(label.length).trim() : null);

/** The list as the file says it; items without a title or a state are left out. */
export function parseKeyKnowledge(text: string): KeyKnowledge {
  const out: KeyKnowledge = { reviewedOn: null, lastChange: null, items: [] };
  let item: { title: string; reason: string; known: boolean | null; files: string[] } | null = null;
  const close = () => {
    if (item && item.title && item.known !== null) out.items.push({ title: item.title, reason: item.reason, known: item.known, files: item.known ? item.files : [] });
    item = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^##(\s|$)/.test(line)) {
      close();
      item = { title: oneLine(line.slice(2), KEY_TITLE_MAX), reason: '', known: null, files: [] };
      continue;
    }
    if (!item) {
      const reviewed = after(line, REVIEWED);
      if (reviewed !== null) out.reviewedOn = /^\d{4}-\d{2}-\d{2}$/.test(reviewed) ? reviewed : null;
      const change = after(line, CHANGE);
      if (change !== null) out.lastChange = change ? oneLine(change, KEY_CHANGE_MAX) : null;
      continue;
    }
    const reason = after(line, REASON);
    if (reason !== null) item.reason = oneLine(reason, KEY_REASON_MAX);
    const state = after(line, STATE)?.toLocaleLowerCase('es');
    if (state === KNOWN) item.known = true;
    else if (state === MISSING) item.known = false;
    const files = after(line, FILES);
    if (files !== null) item.files = [...new Set(files.split(',').map((f) => f.trim()).filter(Boolean))].slice(0, KEY_FILES_MAX);
  }
  close();
  out.items = out.items.slice(0, KEY_ITEMS_MAX);
  return out;
}

/** The file the engine commits. */
export function writeKeyKnowledge(k: KeyKnowledge): string {
  const head = [TITLE, '', ...(k.reviewedOn ? [`${REVIEWED} ${k.reviewedOn}`] : []), ...(k.lastChange ? [`${CHANGE} ${oneLine(k.lastChange, KEY_CHANGE_MAX)}`] : [])];
  const items = k.items.map((i) => [
    `## ${oneLine(i.title, KEY_TITLE_MAX)}`,
    `${REASON} ${oneLine(i.reason, KEY_REASON_MAX)}`,
    `${STATE} ${i.known ? KNOWN : MISSING}`,
    ...(i.known && i.files.length ? [`${FILES} ${i.files.join(', ')}`] : []),
  ]);
  return [head.join('\n'), ...items.map((l) => l.join('\n'))].join('\n\n') + '\n';
}

