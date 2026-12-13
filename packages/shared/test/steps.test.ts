import { describe, expect, it } from 'vitest';
import { legacyStep, parseStepItems, STEP_DETAIL_MAX, stepDetail, stepsOf } from '../src/steps';
import { messageFromRow } from '../src/services';

// An agent's steps with their kind and what each looked at
// (agent-working-look.md, PR 2): stored in messages.step_items beside the words
// app builds from before read (messages.steps).

describe('parseStepItems', () => {
  it('reads each step with its kind and detail', () => {
    expect(parseStepItems([{ text: 'Buscando en el correo', kind: 'mail', detail: 'facturas' }])).toEqual([
      { text: 'Buscando en el correo', kind: 'mail', detail: 'facturas' },
    ]);
  });

  it('reads an unknown kind as other, and leaves out what has no words', () => {
    expect(parseStepItems([{ text: 'Algo nuevo', kind: 'teleport' }, { kind: 'mail' }, 'Suelto', null, { text: '  ' }])).toEqual([
      { text: 'Algo nuevo', kind: 'other' },
    ]);
  });

  it('is null for a message from before', () => {
    expect(parseStepItems(null)).toBeNull();
    expect(parseStepItems(undefined)).toBeNull();
    expect(parseStepItems({})).toBeNull();
  });

  it('clips a detail too long to glance at, without cutting a character in two', () => {
    expect(parseStepItems([{ text: 'Leyendo', kind: 'files', detail: 'x'.repeat(200) }])?.[0]?.detail).toHaveLength(STEP_DETAIL_MAX);
    expect(Array.from(parseStepItems([{ text: 'Leyendo', kind: 'files', detail: '😀'.repeat(100) }])?.[0]?.detail ?? '')).toHaveLength(STEP_DETAIL_MAX);
  });
});

describe('stepsOf', () => {
  it('takes the items when the message has them', () => {
    const items = [{ text: 'Mirando el calendario', kind: 'calendar' as const }];
    expect(stepsOf({ steps: ['Mirando el calendario'], stepItems: items })).toBe(items);
  });

  it('reads a message from before from its words', () => {
    expect(stepsOf({ steps: ['Leyendo la conversación', 'Buscando en el correo', 'Escribiendo', '9 s'] })).toEqual([
      { text: 'Leyendo la conversación', kind: 'conversation' },
      { text: 'Buscando en el correo', kind: 'other' },
      { text: 'Escribiendo', kind: 'writing' },
      { text: '9 s', kind: 'took' },
    ]);
    expect(legacyStep('Hecho')).toEqual({ text: 'Hecho', kind: 'done' });
  });
});

describe('stepDetail', () => {
  it('says what a call looked at, from the field tools name it by', () => {
    expect(stepDetail({ query: 'facturas de la gestoría', max: 10 })).toBe('facturas de la gestoría');
    expect(stepDetail({ path: 'clientes/acme.md' })).toBe('clientes/acme.md');
  });

  it('keeps it to one short line', () => {
    expect(stepDetail({ query: 'una\n  búsqueda' })).toBe('una búsqueda');
    const long = stepDetail({ title: 'y'.repeat(300) });
    expect(long).toHaveLength(80);
    expect(long?.endsWith('…')).toBe(true);
  });

  it('never cuts a character in two, which the database would refuse', () => {
    const long = stepDetail({ title: `${'a'.repeat(78)}😀😀 y más` });
    expect(long).toBe(`${'a'.repeat(78)}😀…`);
    expect(() => JSON.parse(JSON.stringify(long))).not.toThrow();
    expect(/[\uD800-\uDBFF]$/.test(long!.slice(0, -1))).toBe(false);
  });

  it('says only the site of a link, never its path or query, which may carry a token', () => {
    expect(stepDetail({ url: 'https://app.ejemplo.com/reset?token=abc123' })).toBe('app.ejemplo.com');
    expect(stepDetail({ url: 'https://hooks.zapier.com/hooks/catch/123/s3cr3t' })).toBe('hooks.zapier.com');
    expect(stepDetail({ url: 'no es un enlace' })).toBeUndefined();
  });

  it('says nothing when no field says it', () => {
    expect(stepDetail({ max: 3 })).toBeUndefined();
    expect(stepDetail({ query: '   ' })).toBeUndefined();
    expect(stepDetail(null)).toBeUndefined();
  });
});

describe('messageFromRow', () => {
  it('reads step_items beside the words', () => {
    const m = messageFromRow({
      id: 'm1',
      thread_id: 't1',
      author_kind: 'agent',
      author_user: null,
      author_agent: 'a1',
      author_name: 'Dirección',
      parts: [],
      state: 'working',
      steps: ['Buscando en el correo'],
      step_items: [{ text: 'Buscando en el correo', kind: 'mail', detail: 'facturas' }],
      created_at: '2026-12-13T10:00:00Z',
    });
    expect(m.stepItems).toEqual([{ text: 'Buscando en el correo', kind: 'mail', detail: 'facturas' }]);
  });
});
