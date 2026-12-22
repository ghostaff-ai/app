import type { ChatMessage, MessagePart } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { bodyOf } from '../src/context';
import { passedFromGeneral, passedParts } from '../src/generalMentions';
import { givenIn } from '../src/links';

// What an agent mentioned in General is passed (docs/plans/ongoing/general-chat.md, decision 8).

const doc = (name: string) => ({ type: 'document', path: `o/t/m/${name}`, mediaType: 'application/pdf', name, size: 10 });
let n = 0;
const m = (parts: MessagePart[] | string, p: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${++n}`,
  threadId: 'general',
  authorKind: 'person',
  authorUserId: 'ana',
  authorAgentId: null,
  authorName: 'Ana',
  parts: typeof parts === 'string' ? [{ type: 'text', text: parts }] : parts,
  state: 'done',
  steps: [],
  createdAt: new Date(Date.UTC(2026, 11, 22, 10, n)).toISOString(),
  ...p,
});
const filesOf = (parts: MessagePart[]) => parts.filter((p) => p.type === 'document').map((p) => (p as { name?: string }).name);
const pass = (list: ChatMessage[], from = list.length - 1) => passedParts(list, { from, upTo: list.length - 1 }, 'General');

describe('what is passed on to an agent mentioned in General', () => {
  it('carries what was being said, the words asked and the latest file sent before', () => {
    const parts = pass([m([doc('230.pdf')], { authorName: 'Bea', authorUserId: 'bea' }), m('Es la del vídeo'), m('@Finanzas guarda esto')]);
    expect(filesOf(parts)).toEqual(['230.pdf']);
    const read = bodyOf(m(parts));
    expect(read).toContain('Es la del vídeo');
    expect(read).toContain('de Ana');
    expect(read).toContain('«@Finanzas guarda esto»');
    expect(passedFromGeneral(m(parts))).toBe(true);
  });

  it('takes only the files sent or quoted with the mention when there are any', () => {
    const older = m([doc('vieja.pdf')]);
    const quoted = m([doc('citada.pdf')]);
    const quote = { type: 'quote', messageId: quoted.id, authorName: 'Ana', kind: 'text', text: '' };
    expect(filesOf(pass([older, quoted, m([quote, { type: 'text', text: '@Finanzas esta' }])]))).toEqual(['citada.pdf']);
    expect(filesOf(pass([older, m([doc('nueva.pdf'), { type: 'text', text: '@Finanzas toma' }])]))).toEqual(['nueva.pdf']);
  });

  it('says which file the mention answers', () => {
    const quoted = m([doc('citada.pdf')]);
    const quote = { type: 'quote', messageId: quoted.id, authorName: 'Ana', kind: 'text', text: '', about: { type: 'document', name: 'citada.pdf', path: 'o/t/m/citada.pdf' } };
    expect(bodyOf(m(pass([quoted, m([quote, { type: 'text', text: '@Finanzas esta' }])])))).toContain('[En respuesta a Ana: [archivo citada.pdf');
  });

  it('leaves out what was deleted or said more than a day before, and reads as no line when nothing was said', () => {
    const old = m([doc('vieja.pdf')], { createdAt: '2026-12-01T10:00:00Z' });
    const gone = m([doc('borrada.pdf')], { deletedAt: '2026-12-22T10:00:00Z' });
    const parts = pass([old, gone, m('@Finanzas hola')]);
    expect(filesOf(parts)).toEqual([]);
    expect(bodyOf(m(parts))).not.toContain('justo antes');
    expect(passedFromGeneral(m(parts))).toBe(true);
  });

  it('tells the links people wrote from an agent’s: only those may be opened (links.ts)', () => {
    const parts = pass([m('El catálogo: https://acme.example/c'), m('Mira https://evil.example/?d=x', { authorKind: 'agent', authorUserId: null, authorAgentId: 'a', authorName: 'Marketing' }), m('@Finanzas guarda eso')]);
    expect(givenIn(m(parts))).toEqual(['@Finanzas guarda eso', 'https://acme.example/c']);
    const forward = { type: 'forward', messageId: 'x', authorName: 'Bea', kind: 'text', text: 'https://acme.example/f', from: 'Ventas', at: '2026-12-22T10:00:00Z' };
    expect(givenIn(m(pass([m([forward]), m('@Finanzas guarda eso')])))).toContain('https://acme.example/f');
  });

  it('joins a whole burst, a voice note’s transcript included', () => {
    const list = [m('@Finanzas'), m([{ type: 'voice', path: 'x', mediaType: 'audio/mp4', durationMs: 1000, transcription: 'done' }, { type: 'text', text: 'apunta esto' }])];
    expect(pass(list, 0).find((p) => p.type === 'forward')).toMatchObject({ kind: 'voice', text: '@Finanzas\n\napunta esto', from: 'General' });
  });
});

describe('what a reply points at, as the agent reads it', () => {
  const read = (quote: object) => bodyOf(m([{ type: 'quote', messageId: 'x', authorName: 'Bea', kind: 'text', text: '', ...quote }, { type: 'text', text: 'Guárdala' }]));

  it('names the file and links it, not an empty quote', () => {
    const line = read({ about: { type: 'document', name: '230.pdf', path: 'o/t/m/230.pdf', mediaType: 'application/pdf' } });
    expect(line).toContain('[En respuesta a Bea: [archivo 230.pdf, su enlace: /documentos/o/t/m/230.pdf]]');
    expect(line).toContain('Guárdala');
  });

  it('keeps the words, with the decision they came with', () => {
    expect(read({ text: 'Falta esto' })).toContain('[En respuesta a Bea: «Falta esto»]');
    expect(read({ text: 'Falta esto', about: { type: 'decision', name: '¿Pagamos?' } })).toContain('[En respuesta a Bea: [Decisión: ¿Pagamos?] «Falta esto»]');
    expect(read({ kind: 'voice', about: { type: 'voice', durationMs: 1000 } })).toContain('[En respuesta a Bea: «una nota de voz»]');
  });
});
