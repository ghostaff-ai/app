import { describe, expect, it } from 'vitest';
import { BLOCKS_TOOL, BLOCKS_TOOLS, drawBlocks } from '../src/messageBlocks';

// Blocks in a chat agent's message (sede-and-trays.md, decision 7): one `dibujar` call, checked whole.
const cohorts = { tipo: 'cohortes', titulo: 'Siguen jugando', unidad: '%', filas: [{ cohorte: 'oct', valores: [100, 40] }] };
const figure = { tipo: 'cifra', titulo: 'Jugadores', valor: 1284 };

describe('drawBlocks', () => {
  it('reads the blocks into a part of the message, in the app’s words', () => {
    const r = drawBlocks({ bloques: [figure, cohorts] }, undefined);
    expect(r.outcome.isError).toBe(false);
    expect(r.part).toEqual({
      type: 'blocks',
      blocks: [
        { kind: 'figure', title: 'Jugadores', value: 1284, unit: null, change: null, period: null },
        { kind: 'cohorts', title: 'Siguen jugando', unit: '%', period: null, cohorts: [{ label: 'oct', values: [100, 40] }], highlight: null },
      ],
    });
    expect(r.outcome.content).toMatch(/2 bloques/);
  });

  it('draws nothing when one block is wrong, and says which and why, so the model fixes it', () => {
    const r = drawBlocks({ bloques: [figure, { tipo: 'cohortes', titulo: 'X', filas: [] }, { tipo: 'embudo' }] }, undefined);
    expect(r.part).toBeUndefined();
    expect(r.outcome.isError).toBe(true);
    expect(r.outcome.content).toMatch(/el bloque 2: unas cohortes necesitan filas; el bloque 3: tipo «embudo» no existe/);
  });

  it('takes one to four blocks, once a message', () => {
    expect(drawBlocks({ bloques: [] }, undefined).outcome.content).toMatch(/al menos un bloque/);
    expect(drawBlocks({}, undefined).outcome.isError).toBe(true);
    expect(drawBlocks('bloques', undefined).outcome.isError).toBe(true);
    expect(drawBlocks({ bloques: Array(5).fill(figure) }, undefined).outcome.content).toMatch(/Como mucho 4/);
    expect(drawBlocks({ bloques: Array(4).fill(figure) }, undefined).part?.blocks).toHaveLength(4);
    const first = drawBlocks({ bloques: [figure] }, undefined).part;
    const again = drawBlocks({ bloques: [cohorts] }, first);
    expect(again.part).toBeUndefined();
    expect(again.outcome.content).toMatch(/una vez por mensaje/);
  });

  it('outside a reply it does nothing', async () => {
    expect(BLOCKS_TOOLS.specs.map((s) => s.name)).toEqual([BLOCKS_TOOL]);
    expect(BLOCKS_TOOLS.writes(BLOCKS_TOOL)).toBe(false);
    expect(BLOCKS_TOOLS.writes('instagram_publish')).toBe(true);
    expect((await BLOCKS_TOOLS.run(BLOCKS_TOOL, { bloques: [figure] })).isError).toBe(true);
  });
});
