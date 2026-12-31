import { describe, expect, it } from 'vitest';
import { blockTitle } from '@ghostaff/shared';
import { readPhoto, writePhotoDay } from '@ghostaff/shared/record';
import { healthPanelSource, healthPanelTools, type PanelBlocks } from '../src/healthPanel';
import type { HealthReadStore, MetricRow } from '../src/healthTools';
import type { WorkoutStore } from '../src/healthTraining';

const DAY = '2026-12-21';
const metric = (name: string, value: number, day = DAY): MetricRow => ({ sourceId: 'band', day, metric: name, value, unit: '' });
const curve = (stage: number, n: number) => (stage << 13).toString(16).padStart(4, '0').repeat(n);

function tools(over: { mayRead?: boolean; metrics?: MetricRow[] } = {}) {
  const saved: { day: string; blocks: PanelBlocks }[] = [];
  const store = {
    mayRead: async () => over.mayRead ?? true,
    metrics: async () => over.metrics ?? [metric('sleep_minutes', 100), metric('resting_hr_bpm', 50), metric('steps', 9000), metric('steps', 7000, '2026-12-20')],
    events: async () => [],
    samples: async (_o: string, day: string) => (day === DAY ? ['18:00', '18:05', '18:10'].map((time) => ({ sourceId: 'band', time, hr: 150, steps: 800, distance: 700 })) : []),
  } as unknown as HealthReadStore;
  const kept = { kind: 'workout', externalId: 'w', startsAt: null, endsAt: null, payload: { date: DAY, start: `${DAY} 10:00`, end: `${DAY} 11:00`, sport: 'pesas', minutes: 60 } };
  const night = { kind: 'sleep', externalId: 's', startsAt: null, endsAt: null, payload: { date: DAY, start: '2026-12-21 00:00', end: '2026-12-21 01:40', deep_minutes: 40, light_minutes: 60, rem_minutes: 0, awake_minutes: 0, raw: { sleepLine: curve(1, 60) + curve(0, 40) } } };
  const workouts = { kept: async () => [kept], dayRecords: async () => [night] } as unknown as WorkoutStore;
  const t = healthPanelTools(healthPanelSource({ store, workouts }), async (day, blocks) => (saved.push({ day, blocks }), 'Guardado'), 'org');
  return { t, saved };
}

describe('health_panel', () => {
  it('works the day out and saves it, with no number passing through the model', async () => {
    const { t, saved } = tools();
    expect(t.writes('health_panel')).toBe(false);
    expect(await t.run('health_panel', { day: DAY, max_hr: 190, sex: 'hombre' })).toEqual({ content: 'Guardado', isError: false });
    const read = readPhoto(writePhotoDay(saved[0]!.blocks));
    expect(read.skipped).toEqual([]);
    const by = (title: string) => read.blocks.find((b) => blockTitle(b) === title);
    expect(by('Resumen')).toMatchObject({ gauges: [{ value: 100 }, { value: null, detail: 'faltan 14 noches' }, { value: expect.any(Number) }] });
    expect(by('Fases del sueño')).toMatchObject({ spans: [{ lane: 2, minutes: 60 }, { lane: 3, minutes: 40 }] });
    expect(by('Deporte del día')).toMatchObject({ items: [{ title: 'Pesas' }, { title: '¿Carrera?' }] });
  });

  it('says what the effort needs when it isn’t told', async () => {
    const { t, saved } = tools();
    await t.run('health_panel', { day: DAY });
    expect(saved[0]!.blocks[0]).toMatchObject({ medidores: [{}, {}, { valor: null, detalle: 'falta tu pulso máx.' }] });
  });

  it('a day that isn’t the person’s counts nowhere', async () => {
    const { t, saved } = tools();
    await t.run('health_panel', { day: DAY });
    expect(saved[0]!.blocks.some((b) => b.titulo === 'Pasos')).toBe(true);
    await t.run('health_panel', { day: DAY, skip_days: ['2026-12-20'] });
    expect(saved[1]!.blocks.some((b) => b.titulo === 'Pasos')).toBe(false);
    expect((await t.run('health_panel', { day: DAY, skip_days: [DAY] })).isError).toBe(true);
    expect((await t.run('health_panel', { day: DAY, skip_days: ['ayer'] })).isError).toBe(true);
  });

  it('saves nothing for a day without data, nor once the space may not read it', async () => {
    const none = tools({ metrics: [] });
    expect(await none.t.run('health_panel', { day: DAY })).toMatchObject({ isError: true, content: expect.stringContaining('No hay datos') });
    const shut = tools({ mayRead: false });
    expect((await shut.t.run('health_panel', { day: DAY })).isError).toBe(true);
    expect((await shut.t.run('health_panel', { day: 'ayer' })).isError).toBe(true);
    expect([...none.saved, ...shut.saved]).toEqual([]);
  });
});
