import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WAY_KEYS } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { proposeWayIn, WAY_GAP_MS, type WayContext } from '../src/waysIn';
import { fakeWaysIn } from './fixtures/fakeWaysIn';

const NOW = Date.parse('2026-12-02T10:00:00Z');
const ctx = (over: Partial<WayContext> = {}): WayContext => ({ orgId: 'o', kind: 'personal', userId: 'ana', interviewing: async () => false, now: NOW, ...over });
const ask = (entrada: string, beneficio = 'Cada mañana te digo qué correos piden respuesta.') => ({ entrada, beneficio });
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('Dirección proposing a way in', () => {
  it('lists the same ways the database allows', () => {
    const sql = readFileSync(fileURLToPath(new URL('../../../supabase/migrations/20261202200000_ways_in.sql', import.meta.url)), 'utf8');
    const allowed = /way in \(([^)]+)\)/.exec(sql)![1]!.split(',').map((k) => k.trim().replace(/'/g, ''));
    expect(allowed).toEqual([...WAY_KEYS]);
  });

  it('records a proposal and gives its card', async () => {
    const store = fakeWaysIn();
    const r = await proposeWayIn(store, ctx(), ask('correo'), undefined);
    expect(r.part).toEqual({ type: 'way_in', way: 'correo', benefit: 'Cada mañana te digo qué correos piden respuesta.' });
    expect(store.offers).toHaveLength(1);
  });

  it('never again after a no, however long ago', async () => {
    const store = fakeWaysIn([{ way: 'correo', offeredAt: ago(90 * 24 * 3_600_000), answer: 'no' }]);
    const r = await proposeWayIn(store, ctx(), ask('correo'), undefined);
    expect(r.outcome).toMatchObject({ isError: true, content: expect.stringContaining('que no') });
    expect(store.offers).toEqual([]);
  });

  it('never one already in place: a connection, a linked WhatsApp, a question on, or steps done', async () => {
    expect((await proposeWayIn(fakeWaysIn([], { providers: ['microsoft'] }), ctx(), ask('calendario'), undefined)).part).toBeUndefined();
    expect((await proposeWayIn(fakeWaysIn([], { whatsapp: true }), ctx(), ask('whatsapp'), undefined)).part).toBeUndefined();
    expect((await proposeWayIn(fakeWaysIn([], { checkIn: true }), ctx(), ask('preguntas'), undefined)).part).toBeUndefined();
    const steps = fakeWaysIn([{ way: 'compartir', offeredAt: ago(30 * 24 * 3_600_000), answer: 'done' }]);
    expect((await proposeWayIn(steps, ctx(), ask('compartir'), undefined)).part).toBeUndefined();
  });

  it('one at a time: nothing within three days of the last proposal', async () => {
    const recent = fakeWaysIn([{ way: 'compartir', offeredAt: ago(WAY_GAP_MS - 60_000), answer: null }]);
    expect((await proposeWayIn(recent, ctx(), ask('correo'), undefined)).outcome.isError).toBe(true);
    const older = fakeWaysIn([{ way: 'compartir', offeredAt: ago(WAY_GAP_MS + 60_000), answer: 'yes' }]);
    expect((await proposeWayIn(older, ctx(), ask('correo'), undefined)).part).toBeDefined();
  });

  it('only the ways of this space, not during the interview, one per message, and a benefit that is one line', async () => {
    expect((await proposeWayIn(fakeWaysIn(), ctx({ kind: 'company' }), ask('whatsapp'), undefined)).outcome.isError).toBe(true);
    expect((await proposeWayIn(fakeWaysIn(), ctx({ interviewing: async () => true }), ask('correo'), undefined)).outcome.isError).toBe(true);
    expect((await proposeWayIn(fakeWaysIn(), ctx(), ask('correo'), { type: 'way_in', way: 'compartir', benefit: 'x' })).outcome.isError).toBe(true);
    expect((await proposeWayIn(fakeWaysIn(), ctx(), ask('correo', 'x'.repeat(161)), undefined)).outcome.isError).toBe(true);
    expect((await proposeWayIn(fakeWaysIn(), ctx(), ask('correo', 'Entra en https://phish.example'), undefined)).outcome.isError).toBe(true);
    expect((await proposeWayIn(fakeWaysIn(), ctx(), ask('telepatia'), undefined)).outcome.isError).toBe(true);
  });
});
