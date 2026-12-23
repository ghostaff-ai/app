import { describe, expect, it } from 'vitest';
import { commentCount, commentThreads, type EpisodeAudio, type EpisodeComment, momentIn } from '../src/programs';

// Comments on an episode (escuchar.md, decision 8), as the player lists them.

const c = (id: string, p: Partial<EpisodeComment> = {}): EpisodeComment => ({
  id, episodeId: 'e', authorKind: 'person', authorId: 'ana', authorName: 'Ana', body: id, atMs: null, lang: 'es', parentId: null, answers: null,
  state: 'done', createdAt: `2026-12-22T10:00:0${id.slice(-1)}Z`, deletedAt: null, ...p,
});
const gone = '2026-12-22T11:00:00Z';

describe('commentThreads', () => {
  it('goes by the moment, those about none last, each with its answers as they came', () => {
    const threads = commentThreads([c('c1'), c('c2', { atMs: 9000 }), c('c3', { atMs: 1000 }), c('r5', { parentId: 'c2' }), c('r4', { parentId: 'c2' })]);
    expect(threads.map((t) => [t.comment.id, t.answers.map((a) => a.id)])).toEqual([['c3', []], ['c2', ['r4', 'r5']], ['c1', []]]);
  });
  it('goes by the moment in the language playing', () => {
    const list = [c('c1', { atMs: 280_000, lang: 'en' }), c('c2', { atMs: 300_000 })];
    expect(commentThreads(list, (x) => (x.lang === 'en' ? x.atMs! * 2 : x.atMs)).map((t) => t.comment.id)).toEqual(['c2', 'c1']);
  });
  it('keeps a deleted comment only while it has answers', () => {
    const list = [c('c1', { deletedAt: gone }), c('c2', { deletedAt: gone }), c('r3', { parentId: 'c2' }), c('r4', { parentId: 'c2', deletedAt: gone })];
    expect(commentThreads(list).map((t) => [t.comment.id, t.answers.length])).toEqual([['c2', 1]]);
    expect(commentCount(list)).toBe(1);
  });
});

describe('momentIn', () => {
  const audio = (lang: string, durationMs: number | null, starts: number[]): EpisodeAudio => ({ lang, path: lang, mediaType: 'audio/mpeg', durationMs, sections: starts.map((startMs) => ({ name: 's', topic: null, startMs })) });
  const es = audio('es', 1000, [0, 400]);
  it('is as far into the same section', () => {
    expect(momentIn(es, audio('en', 800, [0, 200]), 200)).toBe(100);
    expect(momentIn(es, audio('en', 800, [0, 200]), 700)).toBe(500);
    expect(momentIn(es, es, 700)).toBe(700);
  });
  it('is as far into the whole when the sections differ, and unknown without lengths', () => {
    expect(momentIn(es, audio('en', 500, []), 700)).toBe(350);
    expect(momentIn(es, audio('en', null, [0, 200]), 700)).toBeNull();
  });
});
