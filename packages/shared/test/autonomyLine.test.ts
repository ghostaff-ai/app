import { describe, expect, it } from 'vitest';
import { type AgentAutonomy, autonomyLine } from '../src/autonomy';

// The line on an agent's sheet (approvals-and-autonomy.md PR 2).

const k = (kind: string, level: AgentAutonomy['level'], current = true): AgentAutonomy => ({ agentId: 'a', kind, title: kind, level, current });

describe('how much an agent decides alone, in a line', () => {
  it('says what nobody chose, and what it has nothing of', () => {
    expect(autonomyLine([])).toBe('Aún no deja nada para una persona');
    expect(autonomyLine([k('tray:a', 'veto', false)])).toBe('Aún no deja nada para una persona');
    expect(autonomyLine([k('tray:a', null), k('decision:b', null)])).toBe('Sin elegir: como digan sus instrucciones');
  });

  it('counts each level, only of what it still has', () => {
    expect(autonomyLine([k('tray:a', 'asks'), k('decision:b', 'asks')])).toBe('Pregunta siempre');
    expect(autonomyLine([k('tray:a', 'asks'), k('decision:b', null)])).toBe('Pregunta antes en 1 cosa');
    expect(autonomyLine([k('tray:a', 'veto'), k('decision:b', 'veto'), k('tray:c', 'asks'), k('tray:d', 'alone', false)])).toBe('Lo hace salvo veto en 2 cosas');
    expect(autonomyLine([k('tray:a', 'alone')])).toBe('Lo hace solo en 1 cosa');
    expect(autonomyLine([k('tray:a', 'alone'), k('tray:b', 'veto'), k('tray:c', 'veto')])).toBe('Solo en 1 cosa; salvo veto en 2 cosas');
  });

  it('says how many rules an owner signed for it', () => {
    expect(autonomyLine([], 1)).toBe('1 regla firmada');
    expect(autonomyLine([k('tray:a', 'asks')], 2)).toBe('Pregunta siempre · 2 reglas firmadas');
  });
});
