import { isMap as isYamlMap, isSeq, parse, parseDocument } from 'yaml';
import type { SkippedBlock } from '../photo';
import { TRAY_LIMITS, type TrayAction, type TrayItemContent } from '../trays';
import { mediaFormat, readMedia } from './media';
import { bytes, isMap, itemId, link, madridInstant, message, optText as optTextOf, tags, text as textOf, type YamlMap as Map } from './fields';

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

/** The tray's name from a file directly in `bandejas/` (`radar.yaml` → `radar`); null for any other file. */
export function trayNameOf(file: string): string | null {
  const m = /^(.+)\.yaml$/.exec(file);
  return m && TRAY_NAME.test(m[1]!) ? m[1]! : null;
}

export interface ReadTrayItem extends TrayItemContent {
  id: string;
  /** The answers the item carries in `respuestas`, one per person: empty in an ordinary tray. */
  answers: TrayFileAnswer[];
}

export interface ReadTray {
  title: string;
  explanation: string | null;
  actions: TrayAction[];
  /** `cada_uno: true`: each person answers for themselves, in `respuestas`, and an item stays for whoever hasn't. */
  perPerson: boolean;
  /** The items that wait for an answer, in the file's order, at most TRAY_LIMITS.items. */
  items: ReadTrayItem[];
  /** The ids of the items that carry a `respuesta`: shown to nobody. Always empty when `perPerson`. */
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

const text = (v: unknown, field: string) => textOf(v, field, TRAY_LIMITS.text);
const optText = (v: unknown, field: string) => optTextOf(v, field, TRAY_LIMITS.text);
const id = itemId;

function actions(v: unknown): TrayAction[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > TRAY_LIMITS.actions) throw new Error(`acciones debe ser una lista de 2 o ${TRAY_LIMITS.actions}`);
  const out = v.map((a, i) => {
    if (!isMap(a)) throw new Error(`acciones[${i}] debe ser { id, etiqueta }`);
    const action: TrayAction = { id: id(a.id, `acciones[${i}].id`), label: text(a.etiqueta, `acciones[${i}].etiqueta`) };
    if (a.pide_nota !== undefined && a.pide_nota !== null) {
      if (typeof a.pide_nota !== 'boolean') throw new Error(`acciones[${i}].pide_nota debe ser true o false`);
      if (a.pide_nota) action.needsNote = true;
    }
    return action;
  });
  if (new Set(out.map((a) => a.id)).size !== out.length) throw new Error('acciones tiene ids repetidos');
  return out;
}

function flag(v: unknown, field: string): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') throw new Error(`${field} debe ser true o false`);
  return v;
}

/** Whether the item carries an answer: a `respuesta` with something in it (an empty one hides nothing). */
const answered = (e: Map) => (isMap(e.respuesta) ? Object.keys(e.respuesta).length > 0 : e.respuesta !== undefined && e.respuesta !== null && e.respuesta !== '');

/** One person's answer in `respuestas`. */
function fileAnswer(a: unknown, field: string): TrayFileAnswer {
  if (!isMap(a)) throw new Error(`${field} debe ser { accion, por, fecha }`);
  const note = optTextOf(a.nota, `${field}.nota`, TRAY_LIMITS.note);
  return { accion: id(a.accion, `${field}.accion`), ...(note ? { nota: note } : {}), por: text(a.por, `${field}.por`), fecha: text(a.fecha, `${field}.fecha`) };
}

function fileAnswers(v: unknown): TrayFileAnswer[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error('respuestas debe ser una lista');
  const out = v.map((a, i) => fileAnswer(a, `respuestas[${i}]`));
  const by = out.map((a) => a.por);
  if (new Set(by).size !== by.length) throw new Error('respuestas tiene dos de la misma persona');
  return out;
}

function item(e: Map, perPerson: boolean): ReadTrayItem {
  const media = readMedia(e.medios);
  return {
    id: id(e.id, 'id'),
    answers: perPerson ? fileAnswers(e.respuestas) : [],
    title: text(e.titulo, 'titulo'),
    detail: optText(e.detalle, 'detalle'),
    text: optText(e.texto, 'texto'),
    link: link(e.enlace, TRAY_LIMITS.text),
    tags: tags(e.etiquetas, { count: TRAY_LIMITS.tags, length: TRAY_LIMITS.tag }),
    ...(media.length ? { media } : {}),
  };
}

/**
 * Reads an agent's tray. Throws, saying why, only when the whole file can't be read (not YAML, too
 * big, no title, actions it can't show): the sync then keeps the items it had. A bad item is skipped
 * and named.
 */
export function readTray(raw: string): ReadTray {
  if (bytes(raw) > TRAY_LIMITS.fileBytes) throw new Error(`el fichero pasa de ${TRAY_LIMITS.fileBytes / 1000} KB`);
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
    perPerson: flag(data.cada_uno, 'cada_uno'),
    items: [],
    answered: [],
    skipped: [],
  };
  const seen = new Set<string>();
  elementos.forEach((e: unknown, index: number) => {
    const named = isMap(e) && typeof e.id === 'string' ? `«${e.id}»: ` : '';
    try {
      if (!isMap(e)) throw new Error('debe ser un mapa con id y titulo');
      if (tray.perPerson && answered(e)) throw new Error('en una bandeja cada_uno la respuesta va en respuestas, una por persona');
      if (!tray.perPerson && answered(e)) {
        // Answered: only its id matters, so the agent's next item can't take it.
        const done = id(e.id, 'id');
        if (seen.has(done)) throw new Error('id repetido');
        seen.add(done);
        tray.answered.push(done);
        return;
      }
      const read = item(e, tray.perPerson);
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
export const trayAnswerTime = madridInstant;

/**
 * Writes a person's answer into the item's `respuesta` (in a `cada_uno` tray, adds it to `respuestas`), keeping the rest of the file as the agent
 * wrote it (its comments and order). Throws, saying why, when the item is gone, already has an answer
 * (in a `cada_uno` tray, from that person) or the action is not one of the tray's: the record wins.
 */
export function writeTrayAnswer(raw: string, itemId: string, answer: TrayFileAnswer): string {
  const read = readTray(raw);
  if (read.answered.includes(itemId)) throw new Error(`«${itemId}» ya tiene respuesta`);
  const waiting = read.items.find((i) => i.id === itemId);
  if (!waiting) throw new Error(`«${itemId}» ya no está en la bandeja`);
  if (waiting.answers.some((a) => a.por === answer.por)) throw new Error(`«${itemId}» ya tiene respuesta de ${answer.por}`);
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
  if (!read.perPerson) {
    node.set('respuesta', doc.createNode(r));
  } else {
    const given = node.get('respuestas', true);
    if (isSeq(given)) given.add(doc.createNode(r));
    else node.set('respuestas', doc.createNode([r]));
  }
  const out = doc.toString({ lineWidth: 0 });
  // Never write a file we can't read back: an unreadable item is skipped, and the sync would drop it.
  const back = readTray(out);
  const kept = read.perPerson ? back.items.some((i) => i.id === itemId && i.answers.some((a) => a.por === answer.por)) : back.answered.includes(itemId);
  if (!kept) {
    const why = back.skipped.find((k) => k.reason.startsWith(`«${itemId}»`))?.reason;
    throw new Error(`la respuesta a «${itemId}» no se podría leer después${why ? ` (${why})` : ''}`);
  }
  return out;
}

/** How a tray is written, for any agent: its format, its limits and what to do with the answers. Spanish, as every prompt the agents read. */
export function trayFormat(): string[] {
  return [
    'Formato (YAML): `titulo`, `explica` (una frase: qué hay en ella), `acciones` (2 o 3, cada una `{ id, etiqueta }`, en el orden de los botones: la primera es el sí, y deslizar a la izquierda da la segunda; con `pide_nota: true` la que pide unas palabras, como «Yo hubiera puesto…», que no se envía sin nota) y `elementos`, cada uno con `id` (minúsculas, números y guiones, único en el fichero y el mismo en cada ejecución), `titulo` y, si hacen falta, `detalle` (una línea), `texto`, `enlace` (https://…) y `etiquetas` (una lista de palabras).',
    mediaFormat(),
    `Hasta ${TRAY_LIMITS.trays} bandejas, ${TRAY_LIMITS.items} elementos por bandeja, ${TRAY_LIMITS.text} caracteres por texto y ${TRAY_LIMITS.fileBytes / 1000} KB por fichero. Un elemento mal escrito o que los pase no se ve; el resto sí.`,
    'Cuando alguien responde, Ghostaff escribe en el elemento `respuesta` (`accion`, `nota` si la dejó, `por` y `fecha`); nunca la escribas tú. Un elemento con respuesta ya no se le enseña a nadie.',
    'Si cada persona debe responder por sí misma (un aviso que todos tienen que ver, algo que dos personas revisan), pon `cada_uno: true` en la bandeja: el elemento sigue enseñándose a quien no lo ha respondido, y Ghostaff escribe en él una lista `respuestas` con una entrada por persona (`accion`, `nota` si la dejó, `por` y `fecha`), sin `respuesta`; nunca la escribas tú. Ghostaff no quita el elemento: lo quitas tú del fichero cuando tu propia regla lo diga (por ejemplo, cuando todos lo han visto).',
    'En cada ejecución lee las respuestas, haz lo que piden (la nota también cuenta: es una corrección o un matiz) y quita del fichero los elementos respondidos (en una bandeja `cada_uno`, cuando tu regla lo diga).',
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
