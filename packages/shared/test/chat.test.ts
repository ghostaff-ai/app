import { describe, expect, it } from 'vitest';
import { audioLines, completeMention, documentLink, documentLinks, documentPath, fileLine, isAudioPart, mentionQuery, mentionSuggestions, messageText, onlyMentions, splitMentions } from '../src/chat';

describe('messageText', () => {
  it('joins the text parts and skips the rest', () => {
    expect(messageText([{ type: 'text', text: 'Hola' }, { type: 'tool-gmail', state: 'done' }, { type: 'text', text: 'Hecho' }])).toBe('Hola\n\nHecho');
  });
});

describe('agent audio', () => {
  const audio = { type: 'audio', path: 'o/t/m.mp3', mediaType: 'audio/mpeg', durationMs: null, title: 'La Mesa 2026-11-30 (ES)' };
  it('knows an audio part, and not a voice note', () => {
    expect(isAudioPart(audio)).toBe(true);
    expect(isAudioPart({ type: 'voice', path: 'o/t/m.m4a', mediaType: 'audio/mp4', durationMs: 1000, transcription: 'done' })).toBe(false);
    expect(isAudioPart({ type: 'audio', path: 'o/t/m.mp3' })).toBe(false);
  });
  it('reads as a line for an agent, and is not text', () => {
    expect(audioLines([{ type: 'text', text: 'Hola' }, audio])).toEqual(['(Audio: La Mesa 2026-11-30 (ES))']);
    expect(messageText([audio])).toBe('');
  });
});

describe('splitMentions', () => {
  const names = ['Ana', 'Ana María', 'Redes'];
  it('marks known names after an @, longest first', () => {
    expect(splitMentions('@Redes, mira esto con @Ana María', names)).toEqual([
      { text: '@Redes', mention: true },
      { text: ', mira esto con ', mention: false },
      { text: '@Ana María', mention: true },
    ]);
  });
  it('ignores case, but not an @ inside a word or a longer word', () => {
    expect(splitMentions('hola @ana', names)).toEqual([
      { text: 'hola ', mention: false },
      { text: '@ana', mention: true },
    ]);
    expect(splitMentions('ana@redes.com y @Anabel', names)).toEqual([{ text: 'ana@redes.com y @Anabel', mention: false }]);
  });
  it('leaves text with no names alone', () => {
    expect(splitMentions('sin nadie', [])).toEqual([{ text: 'sin nadie', mention: false }]);
  });
});

describe('mentions while typing', () => {
  it('finds the half-typed name after an @', () => {
    expect(mentionQuery('pregunta a @Fin')).toBe('Fin');
    expect(mentionQuery('@')).toBe('');
    expect(mentionQuery('correo@ejemplo')).toBeNull();
    expect(mentionQuery('sin arroba')).toBeNull();
  });
  it('suggests names that start with it, and completes one', () => {
    expect(mentionSuggestions('an', ['Ana', 'Redes', 'Ana María'])).toEqual(['Ana', 'Ana María']);
    expect(completeMention('pregunta a @Fin', 'Finanzas')).toBe('pregunta a @Finanzas ');
  });
});

describe('onlyMentions (general-chat.md, decision 6)', () => {
  const names = ['Secretaría', 'Finanzas', 'Ana'];
  it('gives the names a text tags when it is nothing but mentions', () => {
    expect(onlyMentions('@Secretaría ', names)).toEqual(['Secretaría']);
    expect(onlyMentions(' @finanzas  @Secretaría', names)).toEqual(['Secretaría', 'Finanzas']);
    expect(onlyMentions('', names)).toEqual([]);
  });
  it('is null when the text says anything else', () => {
    expect(onlyMentions('@Secretaría apunta esto', names)).toBeNull();
    expect(onlyMentions('hola', names)).toBeNull();
    expect(onlyMentions('@Nadie', names)).toBeNull();
  });
});

describe('links to a file sent in the chat (direccion-files-everything.md)', () => {
  const path = '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001/factura.pdf';

  it('reads back the path of a link it made, and nothing else', () => {
    expect(documentPath(documentLink(path))).toBe(path);
    expect(documentPath(`/documentos/${path.replace('factura.pdf', '../x')}`)).toBeNull();
    expect(documentPath('/documentos/org/thread/message/factura.pdf')).toBeNull();
    expect(documentPath(`/documentos/${path}/otra`)).toBeNull();
    expect(documentPath(`https://x.y/documentos/${path}`)).toBeNull();
  });

  it('finds the files a note links, each once, named by the link', () => {
    const other = path.replace('40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002').replace('factura.pdf', 'foto.jpg');
    const note = `# Factura\n\nAna pasó [la factura](/documentos/${path}) y [el ticket](/documentos/${other}); otra vez [factura.pdf](/documentos/${path}). [Mal](/documentos/x/y) y [web](https://a.b).`;
    expect(documentLinks(note)).toEqual([
      { name: 'la factura', path },
      { name: 'el ticket', path: other },
    ]);
    expect(documentLinks('Sin archivos.')).toEqual([]);
  });

  it('names a file with its link when it has one', () => {
    expect(fileLine({ name: 'f.pdf', mediaType: 'application/pdf', size: 4096 })).toBe('[Archivo: f.pdf (application/pdf, 4 kB)]');
    expect(fileLine({ name: 'f.pdf', mediaType: 'application/pdf', size: 4096 }, '/documentos/p')).toBe('[Archivo: f.pdf (application/pdf, 4 kB), su enlace: /documentos/p]');
  });
});
