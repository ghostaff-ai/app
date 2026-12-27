import { describe, expect, it } from 'vitest';
import { APPEARANCE_SLOTS, appearanceFrom, appearanceWords, type GhostPart, ghostPartsFrom, partsOfSlot, wornOf } from '../src/appearance';
import { agentFromRow } from '../src/services';

// public.ghost_parts as the database gives it (20261221100000_ghost_parts_two_slots.sql), in its order.
const ROWS = [
  { part: 'bun', slot: 'head', name: 'Moño', model: 'bun-4c8f44044bcf.glb', model_bytes: 197656 },
  { part: 'beret', slot: 'head', name: 'Boina', model: 'beret-1543173a7854.glb', model_bytes: 166316 },
  { part: 'scarf', slot: 'body', name: 'Bufanda', model: 'scarf-e1f91709138c.glb', model_bytes: 422788 },
  { part: 'badge', slot: 'body', name: 'Acreditación', model: 'badge-c83329b159b6.glb', model_bytes: 129084 },
  { part: 'jacket', slot: 'body', name: 'Chaqueta', model: 'jacket-bee0b5141d1a.glb', model_bytes: 714236 },
  { part: 'pocket', slot: 'body', name: 'Bolsillo', model: 'pocket-a877d32474d1.glb', model_bytes: 235012 },
];
const PARTS: GhostPart[] = ghostPartsFrom(ROWS);

describe('how an agent is dressed, as stored (ghost-creator.md)', () => {
  it('is no appearance when nothing is stored, so the agent is drawn as its ghost', () => {
    expect(appearanceFrom(null)).toBeNull();
    expect(appearanceFrom(undefined)).toBeNull();
    expect(appearanceFrom('beret')).toBeNull();
    expect(appearanceFrom(['beret'])).toBeNull();
  });

  it('reads the part in each slot', () => {
    expect(appearanceFrom({ parts: { head: 'beret', body: 'jacket' } })).toEqual({ parts: { head: 'beret', body: 'jacket' } });
  });

  it('keeps a part a later list may have (a newer app\'s), and leaves off a slot it does not know or what is no part\'s id', () => {
    expect(appearanceFrom({ parts: { head: 'crown', body: 'scarf', tail: 'bow' }, colour: 'red' })).toEqual({ parts: { head: 'crown', body: 'scarf' } });
    expect(appearanceFrom({ parts: { head: 'ToString', body: '../x' } })).toEqual({ parts: {} });
  });

  it('has two slots, head and body (Álvaro, 2026-12-21)', () => {
    expect(APPEARANCE_SLOTS).toEqual(['head', 'body']);
  });

  it('reads no neck or «chest» slot: the migration moved those looks to the body', () => {
    expect(appearanceFrom({ parts: { head: 'bun', neck: 'scarf', chest: 'badge' } })).toEqual({ parts: { head: 'bun' } });
  });

  it('keeps the bare base ghost apart from no appearance', () => {
    expect(appearanceFrom({ parts: {} })).toEqual({ parts: {} });
    expect(appearanceFrom({})).toEqual({ parts: {} });
  });

  it('is read with the agent', () => {
    const row = { id: 'a', org_id: 'o', name: 'Finanzas', ghost: 'finanzas' as const, department: 'finanzas' as const, member_default: 'read' as const, runner: 'chat' as const, description: null, schedule: null, accounts: null, created_at: '' };
    expect(agentFromRow(row).appearance).toBeNull();
    expect(agentFromRow({ ...row, appearance: { parts: { head: 'bun', body: 'No pe' } } }).appearance).toEqual({ parts: { head: 'bun' } });
  });
});

describe('the parts there are (public.ghost_parts)', () => {
  it('are read in the database\'s order, each with its slot, name and model', () => {
    expect(PARTS.map((p) => p.part)).toEqual(['bun', 'beret', 'scarf', 'badge', 'jacket', 'pocket']);
    expect(PARTS[1]).toEqual({ part: 'beret', slot: 'head', name: 'Boina', model: 'beret-1543173a7854.glb', bytes: 166316, picture: null });
    expect(partsOfSlot(PARTS, 'body').map((p) => p.part)).toEqual(['scarf', 'badge', 'jacket', 'pocket']);
  });

  it('leave off a row this build cannot use, never failing the rest', () => {
    const odd = [
      { ...ROWS[0], slot: 'tail' }, // a slot added later
      { ...ROWS[0], part: 'Bun' },
      { ...ROWS[0], name: ' ' },
      { ...ROWS[0], model: 'beret-1543173a7854.glb' }, // another part's model
      { ...ROWS[0], model: 'bun-4c8f44044bcf.png' },
      { ...ROWS[0], model_bytes: 0 },
      { ...ROWS[0], model_bytes: '197656' },
      null,
      'bun',
      ROWS[1],
    ];
    expect(ghostPartsFrom(odd).map((p) => p.part)).toEqual(['beret']);
    expect(ghostPartsFrom(null)).toEqual([]);
    expect(ghostPartsFrom({ part: 'bun' })).toEqual([]);
  });

  it('carry each part\'s picture and its box when the row has a good one, and none otherwise', () => {
    const rows = [
      { ...ROWS[0], picture: 'bun-73c4e77daf91.png', picture_box: [104, -35, 47, 40] },
      { ...ROWS[1], picture: null, picture_box: null }, // shows nothing from the front
      { ...ROWS[2], picture: 'beret-f2ebc2f794ce.png', picture_box: [1, 2, 3, 4] }, // another part's
      { ...ROWS[3], picture: 'badge-d08928a83c36.png', picture_box: [1, 2, 3] },
      { ...ROWS[4], picture: 'jacket-f84f41fdfb18.png', picture_box: [1, 2, 0, 4] },
      ROWS[5], // a row from before pictures
    ];
    expect(ghostPartsFrom(rows).map((p) => [p.part, p.picture])).toEqual([
      ['bun', { file: 'bun-73c4e77daf91.png', box: [104, -35, 47, 40] }],
      ['beret', null],
      ['scarf', null],
      ['badge', null],
      ['jacket', null],
      ['pocket', null],
    ]);
  });

  it('say what of a look can be worn: a part there is, in its own slot', () => {
    const worn = wornOf({ parts: { head: 'jacket', body: 'pocket' } }, PARTS);
    expect(worn.map((w) => [w.slot, w.part.part])).toEqual([['body', 'pocket']]);
  });

  it('say what it wears in words, from their names', () => {
    expect(appearanceWords({ parts: {} }, PARTS)).toBe('Nada encima');
    expect(appearanceWords({ parts: { head: 'beret' } }, PARTS)).toBe('Boina');
    expect(appearanceWords({ parts: { head: 'beret', body: 'scarf' } }, PARTS)).toBe('Boina y bufanda');
    expect(appearanceWords({ parts: { body: 'pocket' } }, PARTS)).toBe('Bolsillo');
    expect(appearanceWords({ parts: { head: 'crown' } }, PARTS)).toBe('Nada encima');
  });
});
