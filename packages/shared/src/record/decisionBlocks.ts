import type { Block } from '../blocks';
import type { SkippedBlock } from '../photo';
import { blockTypesFormat, readBlocks } from './blocks';

// What an agent draws on a decision (empresa-equipo-decision.md, decision 10): `bloques` in a
// `por-decidir/*.yaml` (ordago-app/business por-decidir/README.md), blocks of the catalogue
// (record/blocks.ts) the app draws itself, never free HTML. Read tolerantly: a block of an unknown
// kind, or one that breaks a limit, is skipped and named; the others still show, and the decision is
// never refused for them. Pure, no I/O.

/** The blocks a decision draws at most. */
export const DECISION_BLOCKS = 6;

/**
 * A decision's `bloques` as the app draws them, and what was skipped and why (its place in the list).
 * Never throws: anything but a list is no blocks.
 */
export function readDecisionBlocks(raw: unknown): { blocks: Block[]; skipped: SkippedBlock[] } {
  return readBlocks(raw, DECISION_BLOCKS);
}

/** How the blocks are written, for an agent asking a decision. Spanish, as every prompt the agents read. */
export function decisionBlocksFormat(): string {
  return [
    `\`bloques\` (opcional, hasta ${DECISION_BLOCKS}): lo que dibujas para que se decida en un minuto. El primero se ve arriba, bajo el contexto (si no hay \`medios\`): pon ahí el que decide; los demás, al deslizar. Los dibuja la app; nunca HTML.`,
    'Cuándo: precios o importes comparados → `barras` (marcada la que propones); una evolución → `serie`; dos o tres números → `cifra`; una comparación con varias columnas → `tabla`. Si no hay ninguna cifra que comparar o seguir, no dibujes nada.',
    ...blockTypesFormat(),
    'Nunca inventes una cifra: si no la tienes, no la dibujes.',
  ].join('\n');
}
