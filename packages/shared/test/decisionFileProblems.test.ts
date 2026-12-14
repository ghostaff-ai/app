import { describe, expect, it } from 'vitest';
import { decisionFileProblems } from '../src/record';

const GOOD = [
  'area: empleo',
  'tipo: aplicar-oferta',
  'propone: empleo',
  "creada: '2026-12-14'",
  'pregunta: ¿Aplico a AI Engineer en Qonto?',
  'contexto: Neobanco para pymes; híbrido en Madrid.',
  'recomienda: aplicar',
  'opciones:',
  '- id: aplicar',
  '  texto: Aplicar',
  '- id: descartar',
  '  texto: Descartar',
  '',
].join('\n');

describe('decisionFileProblems: what keeps a decision file from being seen, as the sync judges it', () => {
  it('has nothing to say about a good one', () => {
    expect(decisionFileProblems('empleo-qonto', GOOD)).toEqual([]);
  });

  it('names a file it cannot read: the recommendation as a button’s words, not its id', () => {
    const problems = decisionFileProblems('empleo-qonto', GOOD.replace('recomienda: aplicar', 'recomienda: Aplicar'));
    expect(problems).toEqual([expect.stringContaining('recomienda')]);
    expect(problems[0]).toMatch(/nadie la ve/);
  });

  it('names a file that is not yaml', () => {
    expect(decisionFileProblems('x', 'pregunta: [')).toHaveLength(1);
  });

  it('names what a readable one still gets wrong', () => {
    expect(decisionFileProblems('x', GOOD.replace('contexto: Neobanco', 'contexto: Uso `npm run x`. Neobanco'))).toEqual([expect.stringMatching(/código/)]);
  });
});
