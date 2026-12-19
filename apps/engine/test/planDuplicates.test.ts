import { describe, expect, it } from 'vitest';
import { DUPLICATE_THRESHOLD, findDuplicate, nearDuplicate, titleSimilarity, titleWords } from '../src/planDuplicates';

// The engine's own check on proposals (plan-tab-v2.md, B.5): a title near-identical to one already in the plan is
// not proposed again. It catches the same words said another way, never two different pieces of work that mean the
// same: «contratar asesoría legal» and «conseguir documento firmado por abogado» share no word, and pass. Those rest
// on the prompt.

describe('titleWords', () => {
  it('folds case, accents and punctuation, and leaves out the little words', () => {
    expect(titleWords('Contratar una Asesoría legal.')).toEqual(['contratar', 'asesoria', 'legal']);
    expect(titleWords('Ficha de «Google Play» (Android)')).toEqual(['ficha', 'google', 'play', 'android']);
    expect(titleWords('Diseño: el logo y la web')).toEqual(['diseno', 'logo', 'web']);
  });

  it('keeps what changes the meaning: numbers and «no»', () => {
    expect(titleWords('Pagar el IVA del 2026')).toEqual(['pagar', 'iva', '2026']);
    expect(titleWords('No renovar el dominio')).toEqual(['no', 'renovar', 'dominio']);
  });
});

describe('nearDuplicate', () => {
  const caught: Array<[string, string]> = [
    // The same words, another way.
    ['Contratar asesoría legal', 'Contratar una asesoría legal'],
    ['contratar asesoria legal', 'CONTRATAR ASESORÍA LEGAL'],
    ['Subir la ficha de Google Play', 'Subir ficha a Google Play'],
    ['Firmar el contrato con el abogado', 'Con el abogado, firmar el contrato'],
    // A word and its plural are one.
    ['Preparar la guía legal para los organizadores', 'Preparar guía legal para organizador'],
    ['Llamar a los clientes de Bilbao', 'Llamar al cliente de Bilbao'],
    // One word more among five that match.
    ['Preparar guía legal para compartir con los organizadores', 'Preparar la guía legal para los organizadores'],
  ];
  it.each(caught)('catches «%s» as «%s»', (a, b) => {
    expect(nearDuplicate(a, b)).toBe(true);
    expect(nearDuplicate(b, a)).toBe(true);
  });

  const different: Array<[string, string]> = [
    // Jaime's example: one piece of work in other words. Not the engine's to catch; the prompt merges them.
    ['Contratar asesoría legal', 'Conseguir documento firmado por abogado'],
    ['Contratar asesoría legal', 'Preparar guía legal para compartir con los organizadores'],
    ['Asesoría legal: contratarla y firmar los términos', 'Contratar asesoría legal'],
    // What is done again, another time or somewhere else.
    ['Pagar el IVA de enero', 'Pagar el IVA de febrero'],
    ['Pagar el IVA 2026', 'Pagar el IVA 2027'],
    ['Publicar el post de lanzamiento en Instagram', 'Publicar el post de lanzamiento en LinkedIn'],
    ['Llamar a Pedro', 'Llamar a Juan'],
    // The opposite.
    ['Renovar el dominio', 'No renovar el dominio'],
    // Nothing to compare.
    ['Y', 'De'],
  ];
  it.each(different)('lets «%s» and «%s» through', (a, b) => {
    expect(nearDuplicate(a, b)).toBe(false);
  });

  it('is a share of words in common, held to one threshold', () => {
    expect(titleSimilarity('Contratar asesoría legal', 'Contratar una asesoría legal')).toBe(1);
    expect(titleSimilarity('Pagar el IVA de enero', 'Pagar el IVA de febrero')).toBe(0.5);
    expect(titleSimilarity('Preparar guía legal para compartir con los organizadores', 'Preparar la guía legal para los organizadores')).toBe(0.8);
    expect(DUPLICATE_THRESHOLD).toBe(0.8);
  });
});

describe('findDuplicate', () => {
  const open = [
    { id: 'contratar-asesoria-legal', title: 'Contratar asesoría legal', proposal: true },
    { id: 'ficha', title: 'Subir la ficha de Google Play', proposal: false },
  ];

  it('names the first one in the plan it repeats', () => {
    expect(findDuplicate('Contratar una asesoría legal', open)).toEqual(open[0]);
    expect(findDuplicate('subir ficha a google play', open)).toEqual(open[1]);
  });

  it('is none for what the plan doesn’t have, in its words', () => {
    expect(findDuplicate('Conseguir documento firmado por abogado', open)).toBeUndefined();
    expect(findDuplicate('Contratar asesoría legal', [])).toBeUndefined();
  });
});
