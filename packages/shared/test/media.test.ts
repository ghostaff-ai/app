import { describe, expect, it } from 'vitest';
import { bucketObject, faceOf, mediaFrom, ownImageName, playableMedia } from '../src';
import { decisionGuide, decisionProblems, readDecision, writeDecision } from '../src/record';

describe('mediaFrom', () => {
  it('reads a post of Instagram from any of its addresses, without what tracks the person', () => {
    const reel = { kind: 'instagram', url: 'https://www.instagram.com/reel/DfqkDKXRWe5/' };
    for (const a of ['https://www.instagram.com/reel/DfqkDKXRWe5', 'https://instagram.com/reels/DfqkDKXRWe5/?igsh=abc', 'https://www.instagram.com/ordago.app/reel/DfqkDKXRWe5/', 'https://www.instagram.com/tv/DfqkDKXRWe5/#x']) {
      expect(mediaFrom(a)).toEqual(reel);
    }
  });

  it('refuses what is not a file it can open nor Instagram', () => {
    for (const a of ['https://evil.com/www.instagram.com/reel/DfqkDKXRWe5/', 'https://www.instagram.com.evil.com/reel/DfqkDKXRWe5/', 'http://www.instagram.com/reel/DfqkDKXRWe5/', 'https://www.instagram.com/ordago/', 'gs://b/x.mp4', 'gs://bucket/x.pdf', 'file:///x.mp4', 'javascript:alert(1)']) {
      expect(() => mediaFrom(a), a).toThrow();
    }
  });

  it('reads an image of the card’s agent by its name, and refuses one that is not an image or has a folder', () => {
    expect(mediaFrom('imagen:Portada La Mesa.png')).toEqual({ kind: 'image', url: 'imagen:Portada La Mesa.png' });
    expect(ownImageName('imagen:Portada La Mesa.png')).toBe('Portada La Mesa.png');
    for (const a of ['imagen:guion.pdf', 'imagen:a/b.png', 'imagen:', 'imagen:x.mp4']) expect(() => mediaFrom(a), a).toThrow(/imagen:/);
    expect(ownImageName('gs://b/a.png')).toBeNull();
  });

  it('splits a bucket address, keeping the object as it is', () => {
    expect(bucketObject('gs://my-bucket/a/b c.mp4')).toEqual({ bucket: 'my-bucket', object: 'a/b c.mp4' });
    expect(bucketObject('gs://my-bucket/')).toBeNull();
  });
});

it('playableMedia leaves out a kind this app does not know, and one whose address does not match it', () => {
  const ok = { kind: 'image', url: 'gs://bucket/a.jpg' };
  expect(playableMedia([ok, { kind: 'hologram', url: 'gs://bucket/a.mp4' }, { kind: 'instagram', url: 'https://evil.com/' }, null, 'x'])).toEqual([ok]);
  expect(playableMedia(null)).toEqual([]);
});

describe('a decision’s two layers', () => {
  const file = (over = '') => `area: seo\ntipo: t\npregunta: ¿Cambio el título?\ncontexto: Pocos entran.\npropone: seo\ncreada: 2026-12-12\n${over}`;

  it('survives a write and a read', () => {
    const d = readDecision('x', file("detalle: |\n  Uno.\n\n  Dos: tres.\nmedios: ['gs://bucket/a.mp4']\n"));
    expect(readDecision('x', writeDecision(d))).toEqual(d);
    expect(d.medios).toEqual(['gs://bucket/a.mp4']);
  });

  it('keeps a context too long for the first view under it, before the detail', () => {
    const long = 'a '.repeat(51).trim();
    expect(faceOf({ context: 'corto', detail: 'más' })).toEqual({ context: 'corto', more: 'más' });
    expect(faceOf({ context: long, detail: 'más' })).toEqual({ context: null, more: `${long}\n\nmás` });
    expect(faceOf({ context: 'a '.repeat(50).trim() }).context).not.toBeNull();
  });

  it('names the code in any field, the detail included, and not a word over by one', () => {
    expect(decisionProblems(readDecision('x', file()))).toEqual([]);
    expect(decisionProblems(readDecision('x', file('detalle: Uso `npm run x`.\n')))).toEqual([expect.stringMatching(/código/)]);
    expect(decisionProblems(readDecision('x', file('con_si: uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis\n')))).toEqual([]);
  });

  it('the guide says the same limits it checks', () => {
    expect(decisionGuide()).toMatch(/12 palabras.*\n?.*20 como mucho/);
  });

  it('the guide asks for something to look at, and for what is being asked', () => {
    expect(decisionGuide()).toMatch(/Arriba se ve también una prueba/);
    expect(decisionGuide()).toMatch(/`rumbo`.*`visto-bueno`.*`dinero`/);
  });

  it('asks the agent for a shorter context than the one still shown on the face', () => {
    const words = (n: number) => 'a '.repeat(n).trim();
    const problems = (n: number) => decisionProblems({ ...readDecision('x', file()), contexto: words(n) });
    expect(problems(25)).toEqual([]);
    expect(problems(26)).toEqual([expect.stringMatching(/`contexto` tiene 26 palabras y el máximo es 20/)]);
    expect(faceOf({ context: words(40) }).context).toBe(words(40));
  });

  it('the guide asks for a «Pendiente de ti» as what to do, not as a question', () => {
    expect(decisionGuide()).toMatch(/Pendiente de ti.*en imperativo y sin interrogación/);
  });
});
