import { type BarsBlock, DECISION_BLOCK_LIMITS, type DecisionBlock, PHOTO_LIMITS, type SkippedBlock, type TableBlock } from '../photo';
import { blockFields, readPhotoBlock } from './photo';

// What an agent draws on a decision (empresa-equipo-decision.md, decision 10): `bloques` in a
// `por-decidir/*.yaml` (ordago-app/business por-decidir/README.md), blocks the app draws itself, never
// free HTML. The photo's kinds (meta, cifra, serie, titulares, lista; record/photo.ts) and two of a
// decision's own: `barras`, a few values side by side with one marked, and `tabla`, a header and rows
// of cells. Read tolerantly: a block of an unknown kind, or one that breaks a limit, is skipped and
// named; the others still show, and the decision is never refused for them. Pure, no I/O.

const { text, optText, num, isMap } = blockFields;

/** The kinds an agent may draw on a decision, as it writes them. */
export const DECISION_BLOCK_TYPES = ['cifra', 'serie', 'meta', 'lista', 'titulares', 'barras', 'tabla'] as const;

function bars(b: Record<string, unknown>): BarsBlock {
  if (!Array.isArray(b.barras) || b.barras.length < 2) throw new Error('unas barras necesitan al menos dos barras');
  if (b.barras.length > DECISION_BLOCK_LIMITS.bars) throw new Error(`unas barras tienen como mucho ${DECISION_BLOCK_LIMITS.bars}`);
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
  if (v.length > PHOTO_LIMITS.text) throw new Error(`${field} pasa de ${PHOTO_LIMITS.text} caracteres`);
  return v.trim();
}

function table(b: Record<string, unknown>): TableBlock {
  if (!Array.isArray(b.columnas) || !b.columnas.length) throw new Error('una tabla necesita columnas');
  if (b.columnas.length > DECISION_BLOCK_LIMITS.columns) throw new Error(`una tabla tiene como mucho ${DECISION_BLOCK_LIMITS.columns} columnas`);
  if (!Array.isArray(b.filas) || !b.filas.length) throw new Error('una tabla necesita filas');
  if (b.filas.length > DECISION_BLOCK_LIMITS.rows) throw new Error(`una tabla tiene como mucho ${DECISION_BLOCK_LIMITS.rows} filas`);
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

function readDecisionBlock(b: unknown): DecisionBlock {
  if (isMap(b) && b.tipo === 'barras') return bars(b);
  if (isMap(b) && b.tipo === 'tabla') return table(b);
  if (isMap(b) && !DECISION_BLOCK_TYPES.includes(String(b.tipo) as (typeof DECISION_BLOCK_TYPES)[number])) {
    throw new Error(`tipo «${String(b.tipo)}» no existe; los tipos son ${DECISION_BLOCK_TYPES.join(', ')}`);
  }
  return readPhotoBlock(b);
}

/**
 * A decision's `bloques` as the app draws them, and what was skipped and why (its place in the list).
 * Never throws: anything but a list is no blocks.
 */
export function readDecisionBlocks(raw: unknown): { blocks: DecisionBlock[]; skipped: SkippedBlock[] } {
  const blocks: DecisionBlock[] = [];
  const skipped: SkippedBlock[] = [];
  if (!Array.isArray(raw)) return { blocks, skipped };
  raw.forEach((b: unknown, index: number) => {
    if (blocks.length >= DECISION_BLOCK_LIMITS.blocks) {
      skipped.push({ index, reason: `pasa de ${DECISION_BLOCK_LIMITS.blocks} bloques` });
      return;
    }
    try {
      blocks.push(readDecisionBlock(b));
    } catch (e) {
      skipped.push({ index, reason: e instanceof Error ? e.message : String(e) });
    }
  });
  return { blocks, skipped };
}

/** How the blocks are written, for an agent asking a decision. Spanish, as every prompt the agents read. */
export function decisionBlocksFormat(): string {
  return [
    `\`bloques\` (opcional, hasta ${DECISION_BLOCK_LIMITS.blocks}): lo que dibujas para que se decida en un minuto, debajo de la pregunta. Los dibuja la app; nunca HTML.`,
    'Cuándo: precios o importes comparados → `barras`; una evolución → `serie`; dos o tres números → `cifra`; una comparación con varias columnas → `tabla`. Si el contexto ya lo dice en una frase, no dibujes nada.',
    `- \`barras\`: titulo, unidad y barras (de 2 a ${DECISION_BLOCK_LIMITS.bars}), cada una con etiqueta, valor (cero o más) y \`marcada: true\` en la que propones.`,
    `- \`tabla\`: titulo, columnas (hasta ${DECISION_BLOCK_LIMITS.columns}) y filas (hasta ${DECISION_BLOCK_LIMITS.rows}), cada fila con tantas celdas como columnas.`,
    '- `cifra`: titulo, valor, unidad, cambio (fracción: 0.06 es +6 %) y periodo. `serie`: titulo, unidad, forma (lineas o barras) y puntos [[fecha o etiqueta, valor], …]. `lista`, `meta` y `titulares` como en la foto.',
    'Nunca inventes una cifra: si no la tienes, no la dibujes.',
  ].join('\n');
}
