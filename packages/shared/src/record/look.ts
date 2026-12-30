import type { BlockKind } from '../blocks';
import { type BlockLook, chartsFor, sizesFor, type WidgetChart, type WidgetColor, type WidgetSize, type WidgetStyle } from '../widgets';

// A widget's look as the record writes it, in Spanish (widget-look.md, «The files»): `aspecto` on a block of an
// agent's photo, and each entry of `foto-ajustes.yaml`. Both read and written here. Pure, no I/O.

type Map = Record<string, unknown>;

const SIZES: Record<string, WidgetSize> = { pequeno: 'small', mediano: 'medium', grande: 'large' };
const STYLES: Record<string, WidgetStyle> = { claro: 'plain', tinte: 'tint', color: 'fill' };
export const COLORS: Record<string, WidgetColor> = { violeta: 'violet', azul: 'blue', turquesa: 'teal', rosa: 'pink', celeste: 'sky', tinta: 'ink' };
const CHARTS: Record<string, WidgetChart> = {
  camino: 'path',
  anillo: 'ring',
  progreso: 'progress',
  cifra: 'figure',
  lineas: 'lines',
  barras: 'bars',
  area: 'area',
  horizontales: 'horizontal',
  calor: 'heatmap',
  tabla: 'table',
  lista: 'list',
  titulares: 'headlines',
  anillos: 'rings',
  filas: 'rows',
  fases: 'stages',
};
/** Each kind as the record names it (`tipo`). */
export const TIPOS: Record<BlockKind, string> = { goal: 'meta', figure: 'cifra', series: 'serie', headlines: 'titulares', list: 'lista', bars: 'barras', table: 'tabla', cohorts: 'cohortes', gauges: 'medidores', readings: 'desglose', spans: 'tramos' };

const own = <T>(m: Record<string, T>, k: unknown): T | undefined => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(m, k) ? m[k] : undefined);
const spanish = <T>(m: Record<string, T>, v: T): string => Object.keys(m).find((k) => m[k] === v)!;
const words = (m: Record<string, unknown>) => Object.keys(m).join(', ');

/** The kind a `tipo` names, or undefined. */
export const kindOfTipo = (tipo: unknown): BlockKind | undefined => (Object.keys(TIPOS) as BlockKind[]).find((k) => TIPOS[k] === tipo);

/**
 * The look keys of a map (`tamano`, `estilo`, `color`, `grafico`, `fijado`), for a block of `kind`. Strict: a value it
 * doesn't know, a chart the kind can't draw or a size that chart can't take throws, saying which (`where`, «aspecto»).
 */
export function readLookKeys(m: Map, kind: BlockKind, where: string): BlockLook {
  const look: BlockLook = {};
  const pick = <T>(key: string, table: Record<string, T>): T | undefined => {
    if (m[key] === undefined || m[key] === null) return undefined;
    const v = own(table, m[key]);
    if (v === undefined) throw new Error(`${where}.${key} debe ser ${words(table)}`);
    return v;
  };
  const size = pick('tamano', SIZES);
  const style = pick('estilo', STYLES);
  const color = pick('color', COLORS);
  const chart = pick('grafico', CHARTS);
  if (chart !== undefined && !chartsFor(kind).includes(chart)) {
    throw new Error(`${where}.grafico de ${TIPOS[kind]} debe ser ${chartsFor(kind).map((c) => spanish(CHARTS, c)).join(', ')}`);
  }
  if (size !== undefined) {
    const fits = sizesFor(kind, chart ?? chartsFor(kind)[0]!);
    if (!fits.includes(size)) throw new Error(`${where}.tamano de ${TIPOS[kind]}${chart ? ` en ${spanish(CHARTS, chart)}` : ''} debe ser ${fits.map((s) => spanish(SIZES, s)).join(', ')}`);
  }
  if (m.fijado !== undefined && m.fijado !== null && typeof m.fijado !== 'boolean') throw new Error(`${where}.fijado debe ser true o false`);
  if (size) look.size = size;
  if (style) look.style = style;
  if (color) look.color = color;
  if (chart) look.chart = chart;
  if (typeof m.fijado === 'boolean') look.pinned = m.fijado;
  return look;
}

/** A block's `aspecto`, or undefined when it has none. Throws as readLookKeys. */
export function readAspecto(raw: unknown, kind: BlockKind): BlockLook | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('aspecto debe ser un mapa');
  const look = readLookKeys(raw as Map, kind, 'aspecto');
  return Object.keys(look).length ? look : undefined;
}

/** A look in the record's words, only the keys it has. */
export function lookKeys(look: BlockLook): Map {
  const m: Map = {};
  if (look.size) m.tamano = spanish(SIZES, look.size);
  if (look.style) m.estilo = spanish(STYLES, look.style);
  if (look.color) m.color = spanish(COLORS, look.color);
  if (look.chart) m.grafico = spanish(CHARTS, look.chart);
  if (look.pinned !== undefined) m.fijado = look.pinned;
  return m;
}

/** How an agent writes `aspecto`, for every agent's prompt. */
export function aspectoFormat(): string[] {
  const chartsOf = (kind: BlockKind) => chartsFor(kind).map((c) => spanish(CHARTS, c)).join(', ');
  return [
    `Cada bloque lleva \`aspecto\`, cómo se ve entre tus widgets: \`tamano\` (${words(SIZES)}), \`estilo\` (claro: tarjeta blanca con su color de acento; tinte: un lavado suave de su color; color: relleno con un degradado), \`color\` (${words(COLORS)}), \`grafico\` y \`fijado\` (true: sale el primero). Dáselo a cada bloque que añadas.`,
    `Gráficos de cada tipo: meta ${chartsOf('goal')}; serie ${chartsOf('series')}; barras ${chartsOf('bars')}; cohortes ${chartsOf('cohorts')}; los demás, el suyo. En pequeño solo caben una cifra, una meta en anillo o cifra, y una serie en lineas o cifra. En una serie, \`aspecto.grafico\` sustituye a \`forma\`.`,
    'Fija y pon en color solo lo que más importa, uno o dos widgets; el resto en claro o tinte. Si todo destaca, no destaca nada.',
  ];
}
