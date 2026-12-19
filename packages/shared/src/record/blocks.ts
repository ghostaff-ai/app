import {
  type BarsBlock,
  type Block,
  BLOCK_LIMITS,
  type CohortsBlock,
  type FigureBlock,
  type GoalBlock,
  type HeadlinesBlock,
  type ListBlock,
  type ListItemState,
  type PhotoPoint,
  type SeriesBlock,
  type TableBlock,
} from '../blocks';
import type { SkippedBlock } from '../photo';
import { readAspecto } from './look';

// One block as an agent writes it, in Spanish, read into the app's blocks (../blocks.ts): the same
// reader for a photo's `bloques` (photo.ts), a decision's (decisionBlocks.ts) and a chat message's
// (the engine's messageBlocks.ts). A block of a type Ghostaff doesn't draw, or one that breaks a
// limit, throws saying why, in words the agent can fix it from. Pure, no I/O.

/** The block types an agent may write, as it writes them. */
export const BLOCK_TYPES = ['meta', 'cifra', 'serie', 'titulares', 'lista', 'barras', 'tabla', 'cohortes'] as const;

type Map = Record<string, unknown>;

const isMap = (v: unknown): v is Map => !!v && typeof v === 'object' && !Array.isArray(v);

/** A YAML date arrives as a Date or as text: both as `YYYY-MM-DD`. */
function day(v: unknown, field: string): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v.slice(0, 10)))) return v.slice(0, 10);
  throw new Error(`${field} debe ser una fecha (AAAA-MM-DD)`);
}

function text(v: unknown, field: string): string {
  if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`${field} debe ser texto`);
  const s = String(v).trim();
  if (!s) throw new Error(`falta ${field}`);
  if (s.length > BLOCK_LIMITS.text) throw new Error(`${field} pasa de ${BLOCK_LIMITS.text} caracteres`);
  return s;
}

/** Text the agent may leave out, within the blocks' limit. */
export const optText = (v: unknown, field: string): string | null => (v === undefined || v === null || v === '' ? null : text(v, field));

function num(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${field} debe ser un número`);
  return v;
}

const optNum = (v: unknown, field: string): number | null => (v === undefined || v === null ? null : num(v, field));

/** A label written as a YAML date (`2026-10`, `2026-10-01`) is read as its day; any other as text. */
const label = (v: unknown, field: string): string => (v instanceof Date ? day(v, field) : text(v, field));

/** A series' points: `[[día o etiqueta, valor], …]`. */
function points(v: unknown, field: string, days: boolean): PhotoPoint[] {
  if (!Array.isArray(v)) throw new Error(`${field} debe ser una lista de [fecha, valor]`);
  if (v.length > BLOCK_LIMITS.points) throw new Error(`${field} tiene más de ${BLOCK_LIMITS.points} puntos`);
  return v.map((p, i) => {
    if (!Array.isArray(p) || p.length !== 2) throw new Error(`${field}[${i}] debe ser [fecha, valor]`);
    const at = days ? day(p[0], `${field}[${i}]`) : label(p[0], `${field}[${i}]`);
    return [at, num(p[1], `${field}[${i}]`)];
  });
}

function goal(b: Map): GoalBlock {
  const pts = points(b.serie ?? [], 'serie', true);
  const valor = optNum(b.valor, 'valor');
  // `valor` alone is today's point, for an agent that keeps no history yet.
  if (valor !== null && !pts.length) pts.push([new Date().toISOString().slice(0, 10), valor]);
  if (!pts.length) throw new Error('una meta necesita serie o valor');
  const from = day(b.desde ?? pts[0]![0], 'desde');
  const by = day(b.fecha, 'fecha');
  if (Date.parse(by) <= Date.parse(from)) throw new Error('fecha debe ir después de desde');
  return {
    kind: 'goal',
    title: text(b.titulo, 'titulo'),
    unit: optText(b.unidad, 'unidad'),
    base: b.base === undefined ? pts[0]![1] : num(b.base, 'base'),
    from,
    target: num(b.objetivo, 'objetivo'),
    by,
    points: pts,
  };
}

function figure(b: Map): FigureBlock {
  return {
    kind: 'figure',
    title: text(b.titulo, 'titulo'),
    value: num(b.valor, 'valor'),
    unit: optText(b.unidad, 'unidad'),
    change: optNum(b.cambio, 'cambio'),
    period: optText(b.periodo, 'periodo'),
  };
}

function series(b: Map): SeriesBlock {
  const forma = b.forma ?? 'lineas';
  if (forma !== 'lineas' && forma !== 'barras') throw new Error('forma debe ser lineas o barras');
  const pts = points(b.puntos, 'puntos', false);
  if (!pts.length) throw new Error('una serie necesita puntos');
  return { kind: 'series', title: text(b.titulo, 'titulo'), unit: optText(b.unidad, 'unidad'), shape: forma === 'barras' ? 'bars' : 'lines', points: pts };
}

function headlines(b: Map): HeadlinesBlock {
  const h: HeadlinesBlock = { kind: 'headlines', did: optText(b.hizo, 'hizo'), found: optText(b.encontro, 'encontro'), changes: optText(b.cambia, 'cambia') };
  if (!h.did && !h.found && !h.changes) throw new Error('unos titulares necesitan hizo, encontro o cambia');
  return h;
}

const STATES: Record<string, ListItemState> = { espera: 'waiting', hecho: 'done', previsto: 'planned', fallo: 'failed' };

function list(b: Map): ListBlock {
  if (!Array.isArray(b.elementos) || !b.elementos.length) throw new Error('una lista necesita elementos');
  if (b.elementos.length > BLOCK_LIMITS.items) throw new Error(`una lista tiene como mucho ${BLOCK_LIMITS.items} elementos`);
  return {
    kind: 'list',
    title: text(b.titulo, 'titulo'),
    items: b.elementos.map((e, i) => {
      if (!isMap(e)) throw new Error(`elementos[${i}] debe ser un mapa`);
      const estado = e.estado === undefined || e.estado === null ? null : STATES[String(e.estado)];
      if (estado === undefined) throw new Error(`elementos[${i}].estado debe ser ${Object.keys(STATES).join(', ')}`);
      return { title: text(e.titulo, `elementos[${i}].titulo`), detail: optText(e.detalle, `elementos[${i}].detalle`), state: estado };
    }),
  };
}

function bars(b: Map): BarsBlock {
  if (!Array.isArray(b.barras) || b.barras.length < 2) throw new Error('unas barras necesitan al menos dos barras');
  if (b.barras.length > BLOCK_LIMITS.bars) throw new Error(`unas barras tienen como mucho ${BLOCK_LIMITS.bars}`);
  return {
    kind: 'bars',
    title: text(b.titulo, 'titulo'),
    unit: optText(b.unidad, 'unidad'),
    bars: b.barras.map((x, i) => {
      if (!isMap(x)) throw new Error(`barras[${i}] debe ser un mapa con etiqueta y valor`);
      const value = num(x.valor, `barras[${i}].valor`);
      if (value < 0) throw new Error(`barras[${i}].valor no puede ser negativo`);
      return { label: text(x.etiqueta, `barras[${i}].etiqueta`), value, marked: x.marcada === true };
    }),
  };
}

/** A cell: text or a number, or empty. */
function cell(v: unknown, field: string): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v !== 'string') throw new Error(`${field} debe ser texto`);
  if (v.length > BLOCK_LIMITS.text) throw new Error(`${field} pasa de ${BLOCK_LIMITS.text} caracteres`);
  return v.trim();
}

function table(b: Map): TableBlock {
  if (!Array.isArray(b.columnas) || !b.columnas.length) throw new Error('una tabla necesita columnas');
  if (b.columnas.length > BLOCK_LIMITS.columns) throw new Error(`una tabla tiene como mucho ${BLOCK_LIMITS.columns} columnas`);
  if (!Array.isArray(b.filas) || !b.filas.length) throw new Error('una tabla necesita filas');
  if (b.filas.length > BLOCK_LIMITS.rows) throw new Error(`una tabla tiene como mucho ${BLOCK_LIMITS.rows} filas`);
  const header = b.columnas.map((c, i) => text(c, `columnas[${i}]`));
  return {
    kind: 'table',
    title: text(b.titulo, 'titulo'),
    header,
    rows: b.filas.map((r, i) => {
      if (!Array.isArray(r) || r.length !== header.length) throw new Error(`filas[${i}] debe tener ${header.length} celdas`);
      return r.map((c, j) => cell(c, `filas[${i}][${j}]`));
    }),
  };
}

const sameLabel = (a: string, b: string) => a.toLocaleLowerCase('es') === b.toLocaleLowerCase('es');

function cohorts(b: Map): CohortsBlock {
  if (!Array.isArray(b.filas) || !b.filas.length) throw new Error('unas cohortes necesitan filas');
  if (b.filas.length > BLOCK_LIMITS.cohorts) throw new Error(`unas cohortes tienen como mucho ${BLOCK_LIMITS.cohorts} filas`);
  const rows = b.filas.map((r, i) => {
    if (!isMap(r)) throw new Error(`filas[${i}] debe ser un mapa con cohorte y valores`);
    const name = label(r.cohorte, `filas[${i}].cohorte`);
    if (!Array.isArray(r.valores) || !r.valores.length) throw new Error(`filas[${i}].valores debe ser una lista de números`);
    if (r.valores.length > BLOCK_LIMITS.periods) throw new Error(`filas[${i}].valores tiene más de ${BLOCK_LIMITS.periods} periodos`);
    return { label: name, values: r.valores.map((v, j) => num(v, `filas[${i}].valores[${j}]`)) };
  });
  rows.forEach((r, i) => {
    if (rows.findIndex((o) => sameLabel(o.label, r.label)) !== i) throw new Error(`la cohorte «${r.label}» está repetida`);
  });
  const destacar = b.destacar === undefined || b.destacar === null || b.destacar === '' ? null : label(b.destacar, 'destacar');
  const highlight = destacar === null ? null : rows.find((r) => sameLabel(r.label, destacar));
  if (highlight === undefined) throw new Error(`destacar «${destacar}» no es ninguna cohorte de filas`);
  return {
    kind: 'cohorts',
    title: text(b.titulo, 'titulo'),
    unit: optText(b.unidad, 'unidad'),
    period: optText(b.periodo, 'periodo'),
    cohorts: rows,
    highlight: highlight?.label ?? null,
  };
}

const READERS: Record<(typeof BLOCK_TYPES)[number], (b: Map) => Block> = {
  meta: goal,
  cifra: figure,
  serie: series,
  titulares: headlines,
  lista: list,
  barras: bars,
  tabla: table,
  cohortes: cohorts,
};

/** One block as the agent wrote it, or why it can't be drawn. */
export function readBlock(b: unknown): Block {
  if (!isMap(b)) throw new Error('no es un mapa');
  const tipo = String(b.tipo);
  // Own keys only: «constructor» or «toString» are no type.
  const read = Object.prototype.hasOwnProperty.call(READERS, tipo) ? READERS[tipo as keyof typeof READERS] : undefined;
  if (!read) throw new Error(`tipo «${String(b.tipo)}» no existe; los tipos son ${BLOCK_TYPES.join(', ')}`);
  const block = read(b);
  const look = readAspecto(b.aspecto, block.kind);
  return look ? { ...block, look } : block;
}

/**
 * A list of blocks, up to `max`: those that can be drawn, and what was skipped and why (its place in
 * the list). Never throws: anything but a list is no blocks.
 */
export function readBlocks(raw: unknown, max: number): { blocks: Block[]; skipped: SkippedBlock[] } {
  const blocks: Block[] = [];
  const skipped: SkippedBlock[] = [];
  if (!Array.isArray(raw)) return { blocks, skipped };
  raw.forEach((b: unknown, index: number) => {
    if (blocks.length >= max) {
      skipped.push({ index, reason: `pasa de ${max} bloques` });
      return;
    }
    try {
      blocks.push(readBlock(b));
    } catch (e) {
      skipped.push({ index, reason: e instanceof Error ? e.message : String(e) });
    }
  });
  return { blocks, skipped };
}

/** How each type is written, one line each, for every agent's prompt. Spanish, as every prompt the agents read. */
export function blockTypesFormat(): string[] {
  const L = BLOCK_LIMITS;
  return [
    '- `meta`: titulo, unidad, base, desde, objetivo, fecha (cuándo alcanzarlo) y serie [[AAAA-MM-DD, valor], …]. Ghostaff calcula si vas por encima o por debajo del camino.',
    '- `cifra`: titulo, valor, unidad, cambio (fracción frente al periodo anterior: 0.06 es +6 %) y periodo.',
    `- \`serie\`: titulo, unidad, forma (lineas o barras) y puntos [[fecha o etiqueta, valor], …], hasta ${L.points}.`,
    '- `titulares`: hizo, encontro y cambia, una frase cada uno, de lo último que has hecho.',
    `- \`lista\`: titulo y elementos (hasta ${L.items}), cada uno con titulo, detalle y estado (espera, hecho, previsto o fallo).`,
    `- \`barras\`: titulo, unidad y barras (de 2 a ${L.bars}), cada una con etiqueta, valor (cero o más) y \`marcada: true\` en la que quieras resaltar.`,
    `- \`tabla\`: titulo, columnas (hasta ${L.columns}) y filas (hasta ${L.rows}), cada fila con tantas celdas como columnas.`,
    `- \`cohortes\`: titulo, unidad (casi siempre %), periodo (mes o semana), destacar (la cohorte a resaltar; si no, la más reciente) y filas (hasta ${L.cohorts}, de la más antigua a la más reciente), ` +
      `cada una con cohorte (su etiqueta, «oct 2026») y valores (el de cada periodo desde que empezó: 0, 1, 2…, hasta ${L.periods}). Por ejemplo, de cada mes de alta, qué parte sigue activa cada mes después.`,
    `Cada texto de un bloque (titulo, unidad, periodo, detalle, una etiqueta, una celda…) tiene como mucho ${L.text} caracteres: un bloque con uno más largo no se dibuja.`,
  ];
}
