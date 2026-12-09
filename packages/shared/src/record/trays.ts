import { isMap as isYamlMap, isSeq, parse, parseDocument } from 'yaml';
import type { SkippedBlock } from '../photo';
import { TRAY_LIMITS, type TrayAction, type TrayItemContent } from '../trays';
import { madridMinute } from './porDecidir';

// An agent's tray as a file of its record, `agentes/<slug>/bandejas/<nombre>.yaml`
// (docs/plans/ongoing/sede-and-trays.md, «A tray»): Spanish keys, the way the agent writes it, read
// into the app's words. An item over the limits or malformed is skipped and named; the others still
// show. An unknown field is ignored. Pure, no I/O, so the sync, the chat's tools and the tests share it.

export const TRAYS_DIR = 'bandejas';

/** Where an agent's trays are: `agentes/<slug>/bandejas`. */
export const agentTraysDir = (slug: string) => `agentes/${slug}/${TRAYS_DIR}`;

export const trayPath = (slug: string, name: string) => `${agentTraysDir(slug)}/${name}.yaml`;

/** A tray's name, as its file is named: lower case, digits and dashes. */
export const TRAY_NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** An item's or an action's id: unique in the file, stable across the agent's runs. */
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** The tray's name from a file directly in `bandejas/` (`radar.yaml` → `radar`); null for any other file. */
export function trayNameOf(file: string): string | null {
  const m = /^(.+)\.yaml$/.exec(file);
  return m && TRAY_NAME.test(m[1]!) ? m[1]! : null;
}

export interface ReadTrayItem extends TrayItemContent {
  id: string;
}

export interface ReadTray {
  title: string;
  explanation: string | null;
  actions: TrayAction[];
  /** The items that wait for an answer, in the file's order, at most TRAY_LIMITS.items. */
  items: ReadTrayItem[];
  /** The ids of the items that carry a `respuesta`: shown to nobody. */
  answered: string[];
  /** The items it could not show, by their place in `elementos`, with why. */
  skipped: SkippedBlock[];
}

/** A person's answer as the file keeps it, under the item's `respuesta`. */
export interface TrayFileAnswer {
  accion: string;
  nota?: string;
  /** Who answered, as they sign. */
  por: string;
  /** When, an ISO instant with Madrid's offset (trayAnswerTime). */
  fecha: string;
}

type Map = Record<string, unknown>;

const isMap = (v: unknown): v is Map => !!v && typeof v === 'object' && !Array.isArray(v);

function text(v: unknown, field: string): string {
  if (v === undefined || v === null) throw new Error(`falta ${field}`);
  if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`${field} debe ser texto`);
  const s = String(v).trim();
  if (!s) throw new Error(`falta ${field}`);
  if (s.length > TRAY_LIMITS.text) throw new Error(`${field} pasa de ${TRAY_LIMITS.text} caracteres`);
  return s;
}

const optText = (v: unknown, field: string): string | null => (v === undefined || v === null || v === '' ? null : text(v, field));

function id(v: unknown, field: string): string {
  // A number would lose what it was written as (`007` reads 7, colliding with `7`): only text.
  if (typeof v === 'number') throw new Error(`${field} debe ser texto: si es solo números, escríbelo entre comillas`);
  const s = typeof v === 'string' ? v.trim() : '';
  if (!ID.test(s)) throw new Error(`${field} debe ser minúsculas, números y guiones (como «asesmus-araba»)`);
  return s;
}

function link(v: unknown): string | null {
  const s = optText(v, 'enlace');
  if (s === null) return null;
  if (!/^https?:\/\/\S+$/i.test(s)) throw new Error('enlace debe empezar por https://');
  return s;
}

function tags(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error('etiquetas debe ser una lista');
  if (v.length > TRAY_LIMITS.tags) throw new Error(`etiquetas tiene más de ${TRAY_LIMITS.tags}`);
  return v.map((t, i) => {
    const s = text(t, `etiquetas[${i}]`);
    if (s.length > TRAY_LIMITS.tag) throw new Error(`etiquetas[${i}] pasa de ${TRAY_LIMITS.tag} caracteres`);
    return s;
  });
}

function actions(v: unknown): TrayAction[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > TRAY_LIMITS.actions) throw new Error(`acciones debe ser una lista de 2 o ${TRAY_LIMITS.actions}`);
  const out = v.map((a, i) => {
    if (!isMap(a)) throw new Error(`acciones[${i}] debe ser { id, etiqueta }`);
    return { id: id(a.id, `acciones[${i}].id`), label: text(a.etiqueta, `acciones[${i}].etiqueta`) };
  });
  if (new Set(out.map((a) => a.id)).size !== out.length) throw new Error('acciones tiene ids repetidos');
  return out;
}

/** Whether the item carries an answer: a `respuesta` with something in it (an empty one hides nothing). */
const answered = (e: Map) => (isMap(e.respuesta) ? Object.keys(e.respuesta).length > 0 : e.respuesta !== undefined && e.respuesta !== null && e.respuesta !== '');

function item(e: Map): ReadTrayItem {
  return {
    id: id(e.id, 'id'),
    title: text(e.titulo, 'titulo'),
    detail: optText(e.detalle, 'detalle'),
    text: optText(e.texto, 'texto'),
    link: link(e.enlace),
    tags: tags(e.etiquetas),
  };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Reads an agent's tray. Throws, saying why, only when the whole file can't be read (not YAML, too
 * big, no title, actions it can't show): the sync then keeps the items it had. A bad item is skipped
 * and named.
 */
export function readTray(raw: string): ReadTray {
  if (new TextEncoder().encode(raw).length > TRAY_LIMITS.fileBytes) throw new Error(`el fichero pasa de ${TRAY_LIMITS.fileBytes / 1000} KB`);
  let data: unknown;
  try {
    data = parse(raw);
  } catch (e) {
    throw new Error(`no es YAML válido: ${message(e).split('\n')[0]}`);
  }
  if (!isMap(data)) throw new Error('el fichero debe ser un mapa con titulo, acciones y elementos');
  const elementos = data.elementos ?? [];
  if (!Array.isArray(elementos)) throw new Error('elementos debe ser una lista');
  const tray: ReadTray = {
    title: text(data.titulo, 'titulo'),
    explanation: optText(data.explica, 'explica'),
    actions: actions(data.acciones),
    items: [],
    answered: [],
    skipped: [],
  };
  const seen = new Set<string>();
  elementos.forEach((e: unknown, index: number) => {
    const named = isMap(e) && typeof e.id === 'string' ? `«${e.id}»: ` : '';
    try {
      if (!isMap(e)) throw new Error('debe ser un mapa con id y titulo');
      if (answered(e)) {
        // Answered: only its id matters, so the agent's next item can't take it.
        const done = id(e.id, 'id');
        if (seen.has(done)) throw new Error('id repetido');
        seen.add(done);
        tray.answered.push(done);
        return;
      }
      const read = item(e);
      if (seen.has(read.id)) throw new Error('id repetido');
      seen.add(read.id);
      if (tray.items.length >= TRAY_LIMITS.items) throw new Error(`pasa de ${TRAY_LIMITS.items} elementos`);
      tray.items.push(read);
    } catch (err) {
      tray.skipped.push({ index, reason: `${named}${message(err)}` });
    }
  });
  return tray;
}

/** `respuesta.fecha`: the minute, Madrid time, with its offset (`2026-12-09T18:02:00+01:00`). */
export function trayAnswerTime(at: Date): string {
  const local = madridMinute(at).replace(' ', 'T');
  const minute = Math.floor(at.getTime() / 60_000) * 60_000;
  const offset = Math.round((Date.parse(`${local}:00Z`) - minute) / 60_000);
  const abs = Math.abs(offset);
  return `${local}:00${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/**
 * Writes a person's answer into the item's `respuesta`, keeping the rest of the file as the agent
 * wrote it (its comments and order). Throws, saying why, when the item is gone, already has an answer
 * or the action is not one of the tray's: the record wins.
 */
export function writeTrayAnswer(raw: string, itemId: string, answer: TrayFileAnswer): string {
  const read = readTray(raw);
  if (read.answered.includes(itemId)) throw new Error(`«${itemId}» ya tiene respuesta`);
  if (!read.items.some((i) => i.id === itemId)) throw new Error(`«${itemId}» ya no está en la bandeja`);
  if (!read.actions.some((a) => a.id === answer.accion)) throw new Error(`«${answer.accion}» no es una de las acciones de la bandeja`);
  const doc = parseDocument(raw);
  const list = doc.get('elementos', true);
  const node = isSeq(list) ? list.items.find((n) => isYamlMap(n) && String(n.get('id')).trim() === itemId) : undefined;
  if (!isYamlMap(node)) throw new Error('el fichero no tiene la forma esperada');
  const r: Record<string, string> = { accion: answer.accion };
  if (answer.nota?.trim()) r.nota = answer.nota.trim();
  r.por = answer.por;
  r.fecha = answer.fecha;
  // An item written on one line takes its answer as a block, readable under it; inside a list written on one line it can't.
  if (isSeq(list) && !list.flow) node.flow = false;
  node.set('respuesta', doc.createNode(r));
  return doc.toString({ lineWidth: 0 });
}

/** How a tray is written, for any agent: its format, its limits and what to do with the answers. Spanish, as every prompt the agents read. */
export function trayFormat(): string[] {
  return [
    'Formato (YAML): `titulo`, `explica` (una frase: qué hay en ella), `acciones` (2 o 3, cada una `{ id, etiqueta }`, en el orden de los botones: la primera es el sí, y deslizar a la izquierda da la segunda) y `elementos`, cada uno con `id` (minúsculas, números y guiones, único en el fichero y el mismo en cada ejecución), `titulo` y, si hacen falta, `detalle` (una línea), `texto`, `enlace` (https://…) y `etiquetas` (una lista de palabras).',
    `Hasta ${TRAY_LIMITS.trays} bandejas, ${TRAY_LIMITS.items} elementos por bandeja, ${TRAY_LIMITS.text} caracteres por texto y ${TRAY_LIMITS.fileBytes / 1000} KB por fichero. Un elemento mal escrito o que los pase no se ve; el resto sí.`,
    'Cuando alguien responde, Ghostaff escribe en el elemento `respuesta` (`accion`, `nota` si la dejó, `por` y `fecha`); nunca la escribas tú. Un elemento con respuesta ya no se le enseña a nadie.',
    'En cada ejecución lee las respuestas, haz lo que piden (la nota también cuenta: es una corrección o un matiz) y quita del fichero los elementos respondidos.',
    'Una bandeja es para lo que se responde en fila y sin pensarlo mucho (organizadores que encontraste, comentarios que contestar, piezas que revisar); lo que hay que pensarse es una decisión. Nunca inventes un elemento ni sus datos.',
  ];
}

/** What an agent on our runner is told about its trays: where they are, how they are written, and their answers. */
export function trayGuide(slug: string): string {
  return [
    `Tus bandejas: \`${agentTraysDir(slug)}/<nombre>.yaml\` en el registro, una por cada tipo de cosa que dejas para que una persona la responda en fila. Ghostaff las enseña en Decisiones. Solo tú las escribes.`,
    ...trayFormat(),
  ].join('\n');
}
