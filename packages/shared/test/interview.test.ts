import { describe, expect, it } from 'vitest';
import { INTERVIEW_TOPICS, interviewLine, interviewProgress, isQuickRepliesPart, quickAnswer } from '../src';

describe('the interview', () => {
  it('has its own topics for a person and for a company, each key once', () => {
    for (const kind of ['personal', 'company'] as const) {
      const keys = INTERVIEW_TOPICS[kind].map((t) => t.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.length).toBeGreaterThanOrEqual(3);
    }
    expect(INTERVIEW_TOPICS.personal[0]!.key).toBe('oficio');
    expect(INTERVIEW_TOPICS.company[0]!.key).toBe('empresa');
  });

  it('leans on no kind of person: no topic is about a band or sleep', () => {
    const all = [...INTERVIEW_TOPICS.personal, ...INTERVIEW_TOPICS.company].map((t) => `${t.key} ${t.ask}`).join(' ');
    expect(all).not.toMatch(/pulsera|whoop|sueño|dormir/i);
  });

  it('counts what is answered and what is left, in order, ignoring keys of the other kind', () => {
    const p = interviewProgress('personal', ['vida', 'empresa']);
    expect(p).toMatchObject({ done: 1, total: 4 });
    expect(p.left.map((t) => t.key)).toEqual(['oficio', 'herramientas', 'objetivo']);
    expect(interviewProgress('company', []).left[0]!.key).toBe('empresa');
  });

  it('says how far it is in the chat header', () => {
    expect(interviewLine('personal', ['oficio', 'herramientas'])).toBe('Conociéndote · 2 de 4');
    expect(interviewLine('company', [])).toBe('Conociendo la empresa · 0 de 4');
  });

  it('reads quick replies only with a list of strings', () => {
    expect(isQuickRepliesPart({ type: 'quick_replies', options: ['Gmail', 'Outlook'] })).toBe(true);
    expect(isQuickRepliesPart({ type: 'quick_replies', options: 'Gmail' })).toBe(false);
    expect(isQuickRepliesPart({ type: 'quick_replies', options: [1, 2] })).toBe(false);
    expect(isQuickRepliesPart({ type: 'text', text: 'hola' })).toBe(false);
  });

  it('reads a question with several answers, and ignores a malformed flag', () => {
    expect(isQuickRepliesPart({ type: 'quick_replies', options: ['Gmail', 'Outlook'], multiple: true })).toBe(true);
    expect(isQuickRepliesPart({ type: 'quick_replies', options: ['Gmail', 'Outlook'], multiple: 'yes' })).toBe(true);
  });

  it('writes the answers picked as one message, with what the person adds below', () => {
    expect(quickAnswer(['Gmail'])).toBe('Gmail');
    expect(quickAnswer(['Gmail', 'Outlook'])).toBe('Gmail y Outlook');
    expect(quickAnswer(['Gmail', 'Outlook', 'WhatsApp'])).toBe('Gmail, Outlook y WhatsApp');
    expect(quickAnswer(['Gmail', 'Outlook'], '  Y el móvil de empresa ')).toBe('Gmail y Outlook\nY el móvil de empresa');
    expect(quickAnswer(['Gmail'], '   ')).toBe('Gmail');
    expect(quickAnswer([], 'Solo hablo por teléfono')).toBe('Solo hablo por teléfono');
  });
});
