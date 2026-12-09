// Blocks in a chat agent's message (docs/plans/ongoing/sede-and-trays.md, decision 7): when its
// numbers read better drawn than as six bullets, the agent calls `dibujar` with blocks of the same
// catalogue as a photo's and a decision's (record/blocks.ts), and the reply's writer (chat.ts) puts
// them under its text as a `blocks` part, drawn by the app's own pieces. A tool, like the quick
// answers (interview.ts), rather than a fenced block in the text: the call is checked whole before
// anything shows, a wrong block comes back to the model to fix while it is still writing, and the
// streamed text never shows half a fence.

import { type BlocksPart, MESSAGE_BLOCKS } from '@ghostaff/shared';
import { BLOCK_TYPES, blockTypesFormat, readBlocks } from '@ghostaff/shared/record';
import type { AgentTools, ToolOutcome, ToolSpec } from './tools';

export const BLOCKS_TOOL = 'dibujar';

const fail = (content: string): ToolOutcome => ({ content, isError: true });

export function blocksToolSpec(): ToolSpec {
  return {
    name: BLOCKS_TOOL,
    description:
      `Draws 1 to ${MESSAGE_BLOCKS} blocks under the text of the message you are writing, inside it, for numbers that read better as a chart or a table than as bullets: ` +
      'a trend, a comparison, cohorts, a few figures side by side. Ghostaff draws them with its own pieces; never HTML. Once per message, with every block together. ' +
      'Only with figures you have; never one you made up. All text in Spanish. How each block is written:\n' +
      blockTypesFormat().join('\n'),
    input_schema: {
      type: 'object',
      properties: {
        bloques: {
          type: 'array',
          description: `1 to ${MESSAGE_BLOCKS} blocks, in the order they show.`,
          items: { type: 'object', properties: { tipo: { type: 'string', enum: [...BLOCK_TYPES] } }, required: ['tipo'] },
        },
      },
      required: ['bloques'],
    },
  };
}

/** The tool for an agent's set of tools. It only works inside a reply, which intercepts it (chat.ts). */
export const BLOCKS_TOOLS: AgentTools = {
  specs: [blocksToolSpec()],
  accounts: [],
  accountProviders: [],
  stepFor: () => 'Dibujando',
  // Only Ghostaff draws; any other name it is asked about is someone else's, and counts as writing.
  writes: (name) => name !== BLOCKS_TOOL,
  actionFor: (name) => name,
  run: async () => fail('Solo se puede dibujar en un mensaje de una conversación.'),
};

/** What every chat agent is told about drawing in its message. */
export const BLOCKS_LINE =
  `Cuando unas cifras se entienden mejor vistas que en puntos (una evolución, una comparación, cohortes, una tabla), dibújalas con ${BLOCKS_TOOL}: ` +
  'salen debajo de tu texto, en el mismo mensaje. Entonces el texto dice la conclusión en una frase y no repite las cifras del dibujo. ' +
  'Si cabe en una frase, no dibujes.';

/** One `dibujar` call as a part of the message; `already` is the message's blocks, if it has them. */
export function drawBlocks(input: unknown, already: BlocksPart | undefined): { part?: BlocksPart; outcome: ToolOutcome } {
  if (already) return { outcome: fail(`Ya hay un dibujo en este mensaje: una vez por mensaje, con todos los bloques juntos (hasta ${MESSAGE_BLOCKS}).`) };
  const raw = typeof input === 'object' && input !== null ? (input as { bloques?: unknown }).bloques : undefined;
  if (!Array.isArray(raw) || !raw.length) return { outcome: fail('Pasa `bloques`: una lista con al menos un bloque.') };
  if (raw.length > MESSAGE_BLOCKS) return { outcome: fail(`Como mucho ${MESSAGE_BLOCKS} bloques por mensaje: quédate con los que más digan.`) };
  const { blocks, skipped } = readBlocks(raw, MESSAGE_BLOCKS);
  if (skipped.length) {
    return { outcome: fail(`No lo dibujo, ${skipped.map((s) => `el bloque ${s.index + 1}: ${s.reason}`).join('; ')}. Corrígelo y vuelve a llamarme con todos.`) };
  }
  return {
    part: { type: 'blocks', blocks },
    outcome: { content: `Dibujado debajo de tu texto (${blocks.length === 1 ? 'un bloque' : `${blocks.length} bloques`}). No repitas sus cifras: di la conclusión.`, isError: false },
  };
}
