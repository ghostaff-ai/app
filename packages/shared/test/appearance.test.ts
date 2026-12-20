import { describe, expect, it } from 'vitest';
import { APPEARANCE_SLOTS, appearanceFrom, appearanceWords, type GhostPart, ghostPartsFrom, partsOfSlot, wornOf } from '../src/appearance';
import { agentFromRow } from '../src/services';

// public.ghost_parts as the database gives it (20261220300000_ghost_parts_downloaded.sql), in its order.
const ROWS = [
  { part: 'bun', slot: 'head', name: 'Moño', model: 'bun-4c8f44044bcf.glb', model_bytes: 197656 },
  { part: 'beret', slot: 'head', name: 'Boina', model: 'beret-1543173a7854.glb', model_bytes: 166316 },
  { part: 'scarf', slot: 'neck', name: 'Bufanda', model: 'scarf-e1f91709138c.glb', model_bytes: 422788 },
  { part: 'badge', slot: 'neck', name: 'Acreditación', model: 'badge-c83329b159b6.glb', model_bytes: 129084 },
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
    expect(appearanceFrom({ parts: { head: 'beret', neck: 'scarf', body: 'jacket' } })).toEqual({ parts: { head: 'beret', neck: 'scarf', body: 'jacket' } });
  });

  it('keeps a part a later list may have (a newer app\'s), and leaves off a slot it does not know or what is no part\'s id', () => {
    expect(appearanceFrom({ parts: { head: 'crown', neck: 'scarf', tail: 'bow' }, colour: 'red' })).toEqual({ parts: { head: 'crown', neck: 'scarf' } });
    expect(appearanceFrom({ parts: { head: 'ToString', neck: 7, body: '../x' } })).toEqual({ parts: {} });
  });

  it('has three slots (Álvaro, 2026-12-20)', () => {
    expect(APPEARANCE_SLOTS).toEqual(['head', 'neck', 'body']);
  });

  it("moves a badge or pocket saved in the first day's «chest» slot to its own, when that one is free", () => {
    expect(appearanceFrom({ parts: { head: 'bun', chest: 'badge' } })).toEqual({ parts: { head: 'bun', neck: 'badge' } });
    expect(appearanceFrom({ parts: { chest: 'pocket' } })).toEqual({ parts: { body: 'pocket' } });
    expect(appearanceFrom({ parts: { neck: 'scarf', chest: 'badge' } })).toEqual({ parts: { neck: 'scarf' } });
    expect(appearanceFrom({ parts: { chest: 'crown' } })).toEqual({ parts: {} });
    expect(appearanceFrom({ parts: { chest: 'jacket' } })).toEqual({ parts: {} });
  });

  it('keeps the bare base ghost apart from no appearance', () => {
    expect(appearanceFrom({ parts: {} })).toEqual({ parts: {} });
    expect(appearanceFrom({})).toEqual({ parts: {} });
  });

  it('is read with the agent', () => {
    const row = { id: 'a', org_id: 'o', name: 'Finanzas', ghost: 'finanzas' as const, department: 'finanzas' as const, member_default: 'read' as const, runner: 'chat' as const, description: null, schedule: null, accounts: null, created_at: '' };
    expect(agentFromRow(row).appearance).toBeNull();
    expect(agentFromRow({ ...row, appearance: { parts: { head: 'bun', neck: 'No pe' } } }).appearance).toEqual({ parts: { head: 'bun' } });
  });
});

describe('the parts there are (public.ghost_parts)', () => {
  it('are read in the database\'s order, each with its slot, name and model', () => {
    expect(PARTS.map((p) => p.part)).toEqual(['bun', 'beret', 'scarf', 'badge', 'jacket', 'pocket']);
    expect(PARTS[1]).toEqual({ part: 'beret', slot: 'head', name: 'Boina', model: 'beret-1543173a7854.glb', bytes: 166316 });
    expect(partsOfSlot(PARTS, 'neck').map((p) => p.part)).toEqual(['scarf', 'badge']);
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

  it('say what of a look can be worn: a part there is, in its own slot', () => {
    const worn = wornOf({ parts: { head: 'crown', neck: 'jacket', body: 'pocket' } }, PARTS);
    expect(worn.map((w) => [w.slot, w.part.part])).toEqual([['body', 'pocket']]);
  });

  it('say what it wears in words, from their names', () => {
    expect(appearanceWords({ parts: {} }, PARTS)).toBe('Nada encima');
    expect(appearanceWords({ parts: { head: 'beret' } }, PARTS)).toBe('Boina');
    expect(appearanceWords({ parts: { head: 'beret', neck: 'scarf', body: 'jacket' } }, PARTS)).toBe('Boina, bufanda y chaqueta');
    expect(appearanceWords({ parts: { neck: 'badge', body: 'pocket' } }, PARTS)).toBe('Acreditación y bolsillo');
    expect(appearanceWords({ parts: { head: 'crown' } }, PARTS)).toBe('Nada encima');
  });
});
