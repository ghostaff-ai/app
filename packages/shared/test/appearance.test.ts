import { describe, expect, it } from 'vitest';
import { APPEARANCE_PARTS, APPEARANCE_SLOTS, appearanceFrom, appearanceWords, partsOfSlot } from '../src/appearance';
import { agentFromRow } from '../src/services';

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

  it('leaves off a slot or part this build does not know, and a part in the wrong slot', () => {
    expect(appearanceFrom({ parts: { head: 'crown', neck: 'scarf', tail: 'bow', body: 'beret' }, colour: 'red' })).toEqual({ parts: { neck: 'scarf' } });
    expect(appearanceFrom({ parts: { head: 'toString' } })).toEqual({ parts: {} });
  });

  it('has three slots: a badge at the neck, a pocket on the body (Álvaro, 2026-12-20)', () => {
    expect(APPEARANCE_SLOTS).toEqual(['head', 'neck', 'body']);
    expect(partsOfSlot('neck')).toEqual(['collar-tie', 'scarf', 'badge']);
    expect(partsOfSlot('body')).toEqual(['jacket', 'pocket']);
  });

  it('moves a badge or pocket saved in the first day\'s «chest» slot to its own, when that one is free', () => {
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
    expect(agentFromRow({ ...row, appearance: { parts: { head: 'bun', neck: 'nope' } } }).appearance).toEqual({ parts: { head: 'bun' } });
  });
});

describe('the parts there are', () => {
  it('puts every part in a slot there is, and every slot has parts', () => {
    for (const p of Object.values(APPEARANCE_PARTS)) expect(APPEARANCE_SLOTS).toContain(p.slot);
    for (const s of APPEARANCE_SLOTS) expect(partsOfSlot(s).length).toBeGreaterThan(0);
    expect(partsOfSlot('head')).toEqual(['bun', 'beret', 'headphones']);
  });

  it('says what it wears in words', () => {
    expect(appearanceWords({ parts: {} })).toBe('Nada encima');
    expect(appearanceWords({ parts: { head: 'beret' } })).toBe('Boina');
    expect(appearanceWords({ parts: { head: 'beret', neck: 'scarf', body: 'jacket' } })).toBe('Boina, bufanda y chaqueta');
    expect(appearanceWords({ parts: { neck: 'badge', body: 'pocket' } })).toBe('Acreditación y bolsillo');
  });
});
