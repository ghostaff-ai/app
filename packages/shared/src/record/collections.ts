import { isMap as isYamlMap, isSeq, parse, parseDocument } from 'yaml';
import { COLLECTION_LIMITS, type CollectionItemContent, type CollectionMoved, type CollectionStage } from '../collections';
import type { SkippedBlock } from '../photo';
import { bytes, isMap, itemId, link, message, optText as optTextOf, tags, text as textOf, type YamlMap } from './fields';

// An agent's collection as a file of its record, `agentes/<slug>/colecciones/<nombre>.yaml`
// (docs/plans/ongoing/sede-and-trays.md, «A collection»): Spanish keys, the way the agent writes it,
// read into the app's words. An item malformed, over the limits or in a stage the file doesn't declare
// is skipped and named; the others still show. An unknown field is ignored. Pure, no I/O, so the sync,
// the chat's tools and the tests share it.

export const COLLECTIONS_DIR = 'colecciones';

/** Where an agent's collections are: `agentes/<slug>/colecciones`. */
export const agentCollectionsDir = (slug: string) => `agentes/${slug}/${COLLECTIONS_DIR}`;

export const collectionPath = (slug: string, name: string) => `${agentCollectionsDir(slug)}/${name}.yaml`;

/** A collection's name, as its file is named: lower case, digits and dashes. */
export const COLLECTION_NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** A filter's key, as `datos` names it: a short word. */
const DATA_KEY = /^[a-z0-9_]{1,40}$/i;

/** The collection's name from a file directly in `colecciones/` (`organizadores.yaml` → `organizadores`); null for any other file. */
export function collectionNameOf(file: string): string | null {
  const m = /^(.+)\.yaml$/.exec(file);
  return m && COLLECTION_NAME.test(m[1]!) ? m[1]! : null;
}

export interface ReadCollectionItem extends CollectionItemContent {
  id: string;
  /** The stage's id, one the file declares. */
  stage: string;
}

export interface ReadCollection {
  title: string;
  explanation: string | null;
  stages: CollectionStage[];
  filters: string[];
  /** In the file's order, at most COLLECTION_LIMITS.items. */
  items: ReadCollectionItem[];
  /** The items it could not show, by their place in `elementos`, with why. */
  skipped: SkippedBlock[];
}

/** A person's move as the file keeps it: the new `fase`, and `movido`. */
export interface CollectionFileMove {
  /** The stage it goes to. */
  fase: string;
  /** The stage it was in when the person moved it: if the file has another now, the agent moved it since and wins. */
  desde: string;
  /** Who moved it, as they sign. */
  por: string;
  /** When, an ISO instant with Madrid's offset (madridInstant). */
  fecha: string;
}

const text = (v: unknown, field: string) => textOf(v, field, COLLECTION_LIMITS.text);
const optText = (v: unknown, field: string) => optTextOf(v, field, COLLECTION_LIMITS.text);

function stages(v: unknown): CollectionStage[] {
  const { minStages: min, stages: max } = COLLECTION_LIMITS;
  if (!Array.isArray(v) || v.length < min || v.length > max) throw new Error(`fases debe ser una lista de ${min} a ${max}`);
  const out = v.map((s, i) => {
    if (!isMap(s)) throw new Error(`fases[${i}] debe ser { id, nombre }`);
    return { id: itemId(s.id, `fases[${i}].id`), name: text(s.nombre, `fases[${i}].nombre`), explanation: optText(s.explica, `fases[${i}].explica`) };
  });
  if (new Set(out.map((s) => s.id)).size !== out.length) throw new Error('fases tiene ids repetidos');
  return out;
}

function filters(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error('filtros debe ser una lista de claves de `datos`');
  if (v.length > COLLECTION_LIMITS.filters) throw new Error(`filtros tiene más de ${COLLECTION_LIMITS.filters}`);
  const out = v.map((f, i) => {
    if (typeof f !== 'string' || !DATA_KEY.test(f.trim())) throw new Error(`filtros[${i}] debe ser una clave de \`datos\` (una palabra, como «provincia»)`);
    return f.trim();
  });
  if (new Set(out).size !== out.length) throw new Error('filtros tiene claves repetidas');
  return out;
}

function data(v: unknown): Record<string, string> {
  if (v === undefined || v === null) return {};
  if (!isMap(v)) throw new Error('datos debe ser un mapa (clave: valor)');
  const keys = Object.keys(v);
  if (keys.length > COLLECTION_LIMITS.data) throw new Error(`datos tiene más de ${COLLECTION_LIMITS.data} claves`);
  const out: Record<string, string> = {};
  for (const k of keys) {
    if (!DATA_KEY.test(k)) throw new Error(`datos: «${k}» no es una clave válida (una palabra)`);
    const x = v[k];
    if (x === null || x === undefined || x === '') continue;
    if (typeof x !== 'string' && typeof x !== 'number' && typeof x !== 'boolean') throw new Error(`datos.${k} debe ser texto, número o sí/no`);
    const s = String(x).trim();
    if (s.length > COLLECTION_LIMITS.datum) throw new Error(`datos.${k} pasa de ${COLLECTION_LIMITS.datum} caracteres`);
    out[k] = s;
  }
  return out;
}

/** The file's `movido`, when it reads as Ghostaff writes it; anything else is no move to show. */
function moved(v: unknown): CollectionMoved | null {
  if (!isMap(v)) return null;
  const { desde, por, fecha } = v;
  if (typeof desde !== 'string' || typeof por !== 'string' || (typeof fecha !== 'string' && !(fecha instanceof Date))) return null;
  return { from: desde, by: por, at: fecha instanceof Date ? fecha.toISOString() : fecha };
}

function item(e: YamlMap, declared: Set<string>): ReadCollectionItem {
  const id = itemId(e.id, 'id');
  const title = text(e.titulo, 'titulo');
  const stage = typeof e.fase === 'string' ? e.fase.trim() : '';
  if (!stage) throw new Error('falta fase');
  if (!declared.has(stage)) throw new Error(`fase «${stage}» no es una de las fases`);
  return {
    id,
    stage,
    title,
    detail: optText(e.detalle, 'detalle'),
    tags: tags(e.etiquetas, { count: COLLECTION_LIMITS.tags, length: COLLECTION_LIMITS.tag }),
    figure: optText(e.cifra, 'cifra'),
    link: link(e.enlace, COLLECTION_LIMITS.text),
    data: data(e.datos),
    moved: moved(e.movido),
  };
}

/**
 * Reads an agent's collection. Throws, saying why, only when the whole file can't be read (not YAML,
 * too big, no title, stages or filters it can't show): the sync then keeps the items it had. A bad
 * item is skipped and named.
 */
export function readCollection(raw: string): ReadCollection {
  if (bytes(raw) > COLLECTION_LIMITS.fileBytes) throw new Error(`el fichero pasa de ${COLLECTION_LIMITS.fileBytes / 1000} KB`);
  let doc: unknown;
  try {
    doc = parse(raw);
  } catch (e) {
    throw new Error(`no es YAML válido: ${message(e).split('\n')[0]}`);
  }
  if (!isMap(doc)) throw new Error('el fichero debe ser un mapa con titulo, fases y elementos');
  const elementos = doc.elementos ?? [];
  if (!Array.isArray(elementos)) throw new Error('elementos debe ser una lista');
  const out: ReadCollection = {
    title: text(doc.titulo, 'titulo'),
    explanation: optText(doc.explica, 'explica'),
    stages: stages(doc.fases),
    filters: filters(doc.filtros),
    items: [],
    skipped: [],
  };
  const declared = new Set(out.stages.map((s) => s.id));
  const seen = new Set<string>();
  elementos.forEach((e: unknown, index: number) => {
    const named = isMap(e) && typeof e.id === 'string' ? `«${e.id}»: ` : '';
    try {
      if (!isMap(e)) throw new Error('debe ser un mapa con id, titulo y fase');
      const read = item(e, declared);
      if (seen.has(read.id)) throw new Error('id repetido');
      seen.add(read.id);
      if (out.items.length >= COLLECTION_LIMITS.items) throw new Error(`pasa de ${COLLECTION_LIMITS.items} elementos`);
      out.items.push(read);
    } catch (err) {
      out.skipped.push({ index, reason: `${named}${message(err)}` });
    }
  });
  return out;
}

/** One move for writeCollectionMoves: the item's id and what goes into it. */
export interface CollectionFileMoveFor extends CollectionFileMove {
  id: string;
}

/**
 * Writes people's moves into their items, each its new `fase` and `movido` with where it was, who and
 * when, keeping the rest of the file as the agent wrote it (its comments and order). A move is refused,
 * saying why, when its item is gone, its stage isn't one of the file's, or the item is no longer where
 * the person saw it: the record wins. The others are written.
 */
export function writeCollectionMoves(raw: string, moves: CollectionFileMoveFor[]): { content: string; written: string[]; refused: Array<{ id: string; reason: string }> } {
  const read = readCollection(raw);
  const declared = new Set(read.stages.map((s) => s.id));
  const where = new Map(read.items.map((i) => [i.id, i.stage]));
  const doc = parseDocument(raw);
  const list = doc.get('elementos', true);
  const elementos = (parse(raw) as YamlMap).elementos as unknown[];
  // The node the reader showed: the first with that id it could read (an earlier broken one, or a later repeat, it skipped).
  const shown = (id: string) =>
    elementos.findIndex((e) => {
      if (!isMap(e) || typeof e.id !== 'string' || e.id.trim() !== id) return false;
      try {
        item(e, declared);
        return true;
      } catch {
        return false;
      }
    });
  const written: string[] = [];
  const refused: Array<{ id: string; reason: string }> = [];
  for (const move of moves) {
    try {
      const stage = where.get(move.id);
      if (stage === undefined) throw new Error(`«${move.id}» ya no está en la colección`);
      if (!declared.has(move.fase)) throw new Error(`«${move.fase}» no es una de las fases de la colección`);
      if (stage !== move.desde) throw new Error(`«${move.id}» ya no está en «${move.desde}» sino en «${stage}»`);
      if (stage === move.fase) throw new Error(`«${move.id}» ya está en «${move.fase}»`);
      const node = isSeq(list) ? list.items[shown(move.id)] : undefined;
      if (!isYamlMap(node)) throw new Error('el fichero no tiene la forma esperada');
      // An item written on one line takes its move as a block, readable under it; inside a list written on one line it can't.
      if (isSeq(list) && !list.flow) node.flow = false;
      node.set('fase', move.fase);
      node.set('movido', doc.createNode({ desde: move.desde, por: move.por, fecha: move.fecha }));
      where.set(move.id, move.fase);
      written.push(move.id);
    } catch (e) {
      refused.push({ id: move.id, reason: message(e) });
    }
  }
  return { content: written.length ? doc.toString({ lineWidth: 0 }) : raw, written, refused };
}

/** One move, as writeCollectionMoves writes it; throws, saying why, when it is refused. */
export function writeCollectionMove(raw: string, id: string, move: CollectionFileMove): string {
  const out = writeCollectionMoves(raw, [{ id, ...move }]);
  if (out.refused.length) throw new Error(out.refused[0]!.reason);
  return out.content;
}

/** How a collection is written, for any agent: its format, its limits and what to do with a move. Spanish, as every prompt the agents read. */
export function collectionFormat(): string[] {
  const L = COLLECTION_LIMITS;
  return [
    'Formato (YAML): `titulo`, `explica` (una frase: qué hay en ella), `fases` (de 2 a 8, en orden, cada una `{ id, nombre, explica }`), `filtros` (claves de `datos` por las que una persona puede filtrar, como `[provincia, recurrencia]`) y `elementos`, cada uno con `id` (minúsculas, números y guiones, único en el fichero y el mismo en cada ejecución), `titulo`, `fase` (el id de una de las fases) y, si hacen falta, `detalle` (una línea), `etiquetas` (una lista de palabras), `cifra` (una cifra corta, «90 jugados»), `enlace` (https://…) y `datos` (un mapa clave: valor corto).',
    `Hasta ${L.collections} colecciones, ${L.items} elementos por colección y ${L.fileBytes / 1000} KB por fichero. Un elemento mal escrito, que los pase o con una \`fase\` que no está en \`fases\` no se ve; el resto sí.`,
    'Una persona puede mover un elemento a otra fase desde Ghostaff: Ghostaff escribe la nueva `fase` y `movido` (`desde`, `por`, `fecha`); nunca escribas tú `movido`. En cada ejecución mira los `movido`, pon al día tus propios datos (por ejemplo la ficha de esa persona o empresa) y, cuando lo hayas hecho, puedes quitar `movido`.',
    'Si tú cambias la `fase` de un elemento, eso manda: un movimiento de una persona que aún no estaba escrito se descarta. Una colección es para lo que vive en fases (organizadores, clientes, piezas en curso); nunca inventes un elemento ni sus datos.',
  ];
}

/** What an agent on our runner is told about its collections: where they are, how they are written, and the moves. */
export function collectionGuide(slug: string): string {
  return [
    `Tus colecciones: \`${agentCollectionsDir(slug)}/<nombre>.yaml\` en el registro, una por cada cosa que sigues por fases. Ghostaff las enseña en tu página de «Metas y datos», como un tablero por fases. Solo tú las escribes.`,
    ...collectionFormat(),
  ].join('\n');
}
