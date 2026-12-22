import { describe, expect, it } from 'vitest';
import type { ChatAgent } from '../src/chat';
import { type EpisodeAudio, type EpisodeFields, type EpisodeStore, episodeTools, readEpisodeFields } from '../src/episodes';

const fields = (o: Record<string, unknown> = {}) => ({
  programa: '  La Mesa ',
  titulo: 'La semana floja de torneos',
  fecha: '2026-12-14',
  resumen: 'Juegan menos, faltan torneos.',
  audios: { es: 'La Mesa 2026-12-14 (ES).mp3', en: 'La Mesa 2026-12-14 (EN)' },
  ...o,
});

describe('an episode’s fields (episodes.ts)', () => {
  it('reads what an agent sends, trimmed, its audios by title in the order given', () => {
    expect(readEpisodeFields(fields({ decision: 'productor-torneos.yaml', guion: 'podcast/episodes/x.md' }))).toEqual({
      program: 'La Mesa',
      description: null,
      title: 'La semana floja de torneos',
      date: '2026-12-14',
      summary: 'Juegan menos, faltan torneos.',
      audios: [
        { lang: 'es', title: 'La Mesa 2026-12-14 (ES)' },
        { lang: 'en', title: 'La Mesa 2026-12-14 (EN)' },
      ],
      script: 'podcast/episodes/x.md',
      decision: 'productor-torneos',
    });
  });

  it('reads each audio’s sections, in seconds, by language', () => {
    const f = readEpisodeFields(fields({ secciones: { es: [{ nombre: ' La mesa ', tema: 'Menos torneos', inicio: 0 }, { nombre: 'El envite', inicio: 412.5 }] } }));
    expect(f.audios).toEqual([
      { lang: 'es', title: 'La Mesa 2026-12-14 (ES)', sections: [{ name: 'La mesa', topic: 'Menos torneos', startMs: 0 }, { name: 'El envite', topic: null, startMs: 412_500 }] },
      { lang: 'en', title: 'La Mesa 2026-12-14 (EN)' },
    ]);
  });

  it('refuses sections it can’t place, saying which', () => {
    const es = (...list: unknown[]) => () => readEpisodeFields(fields({ secciones: { es: list } }));
    const first = { nombre: 'La mesa', inicio: 0 };
    expect(() => readEpisodeFields(fields({ secciones: [first] }))).toThrow('cada idioma y sus partes');
    expect(() => readEpisodeFields(fields({ secciones: { fr: [first] } }))).toThrow('«fr»');
    expect(es()).toThrow('cada idioma y sus partes');
    expect(es('La mesa')).toThrow('cada idioma y sus partes');
    expect(es({ inicio: 0 })).toThrow('Falta `secciones.es[0].nombre`');
    expect(es({ ...first, nombre: 'x'.repeat(41) })).toThrow('pasa de 40');
    expect(es({ ...first, tema: 'x'.repeat(51) })).toThrow('pasa de 50');
    expect(es({ ...first, inicio: 3 })).toThrow('empieza con el audio');
    expect(es(first, { nombre: 'El envite' })).toThrow('`secciones.es[1].inicio` son los segundos');
    expect(es(first, { nombre: 'El envite', inicio: '6:52' })).toThrow('son los segundos');
    expect(es(first, { nombre: 'El envite', inicio: 0 })).toThrow('va después');
    expect(es(...Array.from({ length: 21 }, (_, i) => ({ nombre: 'x', inicio: i })))).toThrow('como mucho 20');
  });

  it('refuses what it can’t publish, saying what to fix', () => {
    expect(() => readEpisodeFields([])).toThrow('objeto JSON');
    expect(() => readEpisodeFields(fields({ programa: undefined }))).toThrow('Falta `programa`');
    expect(() => readEpisodeFields(fields({ titulo: '   ' }))).toThrow('Falta `titulo`');
    expect(() => readEpisodeFields(fields({ fecha: '2026-02-30' }))).toThrow('AAAA-MM-DD');
    expect(() => readEpisodeFields(fields({ fecha: '14/12/2026' }))).toThrow('AAAA-MM-DD');
    expect(() => readEpisodeFields(fields({ resumen: 'x'.repeat(401) }))).toThrow('pasa de 400');
    expect(() => readEpisodeFields(fields({ audios: {} }))).toThrow('al menos un audio');
    expect(() => readEpisodeFields(fields({ audios: ['a.mp3'] }))).toThrow('cada idioma');
    expect(() => readEpisodeFields(fields({ audios: { español: 'a.mp3' } }))).toThrow('no es un idioma');
    expect(() => readEpisodeFields(fields({ audios: { es: 'a', en: 'b', fr: 'c', de: 'd' } }))).toThrow('como mucho 3');
    expect(() => readEpisodeFields(fields({ decision: 'Torneos con premio' }))).toThrow('por-decidir');
  });
});

describe('publicar_episodio, a chat agent’s tool', () => {
  const agent: ChatAgent = { id: 'a1', orgId: 'o1', name: 'Productor', ghost: 'base', department: 'marketing' };
  const memory = (inChat: Record<string, string>) => {
    const published: { fields: EpisodeFields; audios: EpisodeAudio[] }[] = [];
    const store: EpisodeStore = {
      publish: async (_agent, f, audios) => {
        published.push({ fields: f, audios });
        return { programId: 'p', episodeId: 'e', created: published.length === 1 };
      },
      chatAudios: async (_agent, titles) => new Map(titles.filter((t) => t in inChat).map((t) => [t, { path: inChat[t]!, mediaType: 'audio/mpeg', durationMs: t.includes('(ES)') ? 598_786 : null }])),
      announce: async () => {},
    };
    return { store, published };
  };

  it('publishes audios already in its chat, found by their titles', async () => {
    const m = memory({ 'La Mesa 2026-12-14 (ES)': 'o1/t/es.mp3', 'La Mesa 2026-12-14 (EN)': 'o1/t/en.mp3' });
    const tools = episodeTools(m.store, agent);
    expect(tools.writes('publicar_episodio')).toBe(false);
    expect(await tools.run('publicar_episodio', fields())).toEqual({ content: 'Publicado: «La semana floja de torneos» en «La Mesa». Ya está en Decisiones, en Escuchar.', isError: false });
    expect(m.published[0]!.audios).toEqual([
      { lang: 'es', path: 'o1/t/es.mp3', mediaType: 'audio/mpeg', durationMs: 598_786 },
      { lang: 'en', path: 'o1/t/en.mp3', mediaType: 'audio/mpeg' },
    ]);
    expect((await tools.run('publicar_episodio', fields())).content).toBe('Sustituido: «La semana floja de torneos» en «La Mesa».');
  });

  it('publishes each audio with its own sections', async () => {
    const m = memory({ 'La Mesa 2026-12-14 (ES)': 'o1/t/es.mp3', 'La Mesa 2026-12-14 (EN)': 'o1/t/en.mp3' });
    await episodeTools(m.store, agent).run('publicar_episodio', fields({ secciones: { en: [{ nombre: 'La mesa', tema: 'Fewer tournaments', inicio: 0 }] } }));
    expect(m.published[0]!.audios).toEqual([
      { lang: 'es', path: 'o1/t/es.mp3', mediaType: 'audio/mpeg', durationMs: 598_786 },
      { lang: 'en', path: 'o1/t/en.mp3', mediaType: 'audio/mpeg', sections: [{ name: 'La mesa', topic: 'Fewer tournaments', startMs: 0 }] },
    ]);
  });

  it('publishes nothing when an audio isn’t in its chat, and says which', async () => {
    const m = memory({ 'La Mesa 2026-12-14 (ES)': 'o1/t/es.mp3' });
    const out = await episodeTools(m.store, agent).run('publicar_episodio', fields());
    expect(out).toEqual({ content: 'No encuentro en tu chat «La Mesa 2026-12-14 (EN)»: usa el título que tiene el audio en tu chat.', isError: true });
    expect(m.published).toEqual([]);
  });
});
