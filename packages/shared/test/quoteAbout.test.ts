import { describe, expect, it } from 'vitest';
import { aboutLabel, type MessagePart, quoteAbout, quotePart } from '../src/chat';

const pdf = { type: 'document', path: 'o/t/m/f.pdf', mediaType: 'application/pdf', name: 'f.pdf', size: 10 };

describe('what a quoted message carries', () => {
  it('is nothing for words alone, or for the quote it answers', () => {
    expect(quoteAbout([{ type: 'text', text: 'hola' }])).toBeUndefined();
    expect(quoteAbout([{ type: 'quote', messageId: 'x' }, { type: 'text', text: 'hola' }])).toBeUndefined();
    expect(quotePart({ id: 'm', authorName: 'Ana', parts: [{ type: 'text', text: 'hola' }] })).toEqual({ type: 'quote', messageId: 'm', authorName: 'Ana', kind: 'text', text: 'hola' });
  });

  it.each<[string, MessagePart[], string]>([
    ['a PDF', [pdf], 'f.pdf'],
    ['several files', [pdf, { ...pdf, name: 'g.pdf' }, pdf], 'f.pdf y 2 más'],
    ['a photo', [{ ...pdf, mediaType: 'image/jpeg', name: 'IMG_1.jpg' }], 'Foto'],
    ['a voice note', [{ type: 'voice', path: 'p', durationMs: 4000 }], 'Nota de voz'],
    ['an agent’s audio', [{ type: 'audio', path: 'p', title: 'Episodio 3' }], 'Episodio 3'],
    ['a decision', [{ type: 'decision', decisionId: 'd', question: '¿Pagamos?' }], 'Decisión: ¿Pagamos?'],
    ['a proposal', [{ type: 'action', actionId: 'a', label: 'Publicar' }], 'Propuesta: Publicar'],
    ['a chart', [{ type: 'blocks', blocks: [{ kind: 'bars', title: 'Gastos' }] }], 'Gastos'],
    ['headlines', [{ type: 'blocks', blocks: [{ kind: 'headlines' }] }], 'Titulares'],
    ['a key', [{ type: 'key_ask', name: 'eleven', label: 'ElevenLabs' }], 'Clave: ElevenLabs'],
  ])('names %s', (_, parts, label) => expect(aboutLabel(quoteAbout(parts)!)).toBe(label));

  it('takes the file before a decision that comes with it', () => {
    expect(quoteAbout([{ type: 'decision', decisionId: 'd', question: 'q' }, pdf])).toEqual({ type: 'document', name: 'f.pdf', path: 'o/t/m/f.pdf', mediaType: 'application/pdf' });
  });
});
