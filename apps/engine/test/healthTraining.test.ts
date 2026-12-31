import { beforeEach, describe, expect, it } from 'vitest';
import type { DailyMetric, HealthRecord } from '@ghostaff/shared/health';
import { type HealthReadStore, healthToolsOf, type MetricRow, type SampleRow } from '../src/healthTools';
import type { WorkoutStore } from '../src/healthTraining';
import type { AgentTools } from '../src/tools';

const ORG = 'org-mine';
const BAND = 'src-band';
const DAY = '2026-12-21';

let samples: Record<string, SampleRow[]>;
let metrics: MetricRow[];
let records: Map<string, HealthRecord>;
let written: { days: string[]; rows: DailyMetric[] }[];
let mayRead: boolean;
let tools: AgentTools;

const block = (time: string, hr: number | null, steps: number, distance = 0): SampleRow => ({ sourceId: BAND, time, hr, steps, distance });
const metric = (day: string, name: string, value: number): MetricRow => ({ sourceId: BAND, day, metric: name, value, unit: '' });
const night = (day: string, resting: number, sleep: number) => [metric(day, 'resting_hr_bpm', resting), metric(day, 'sleep_minutes', sleep), metric(day, 'steps', 5000)];

beforeEach(async () => {
  samples = { [DAY]: [block('18:00', 140, 800, 700), block('18:05', 150, 820, 720), block('18:10', 146, 790, 690), block('20:00', 60, 0)] };
  metrics = [];
  records = new Map();
  written = [];
  mayRead = true;
  const store: HealthReadStore = {
    mayRead: async () => mayRead,
    sources: async () => [{ id: BAND, provider: 'veepoo', connected: false, consentedAt: '2026-12-20T00:00:00Z', device: null, firstDay: null, lastDay: null }],
    metrics: async (_org, from, to) => metrics.filter((m) => m.day >= from && m.day <= to),
    events: async () => [],
    samples: async (_org, day) => samples[day] ?? [],
  };
  const workouts: WorkoutStore = {
    source: async (org, provider, account) => `${org}|${provider}|${account}`,
    upsertRecords: async (_org, _source, _provider, rs) => rs.forEach((r) => records.set(r.externalId, r)),
    dayRecords: async (_source, kinds, days) => [...records.values()].filter((r) => kinds.includes(r.kind) && days.includes(r.payload.date as string)),
    replaceDayMetrics: async (_source, days, rows) => void written.push({ days, rows }),
    kept: async (_org, from, to) => [...records.values()].filter((r) => (r.payload.date as string) >= from && (r.payload.date as string) <= to),
    remove: async (org, kind, id) => {
      const r = records.get(id);
      if (r?.kind !== kind) return null;
      records.delete(id);
      return r ? { sourceId: kind === 'awake' ? BAND : `${org}|manual|workouts`, day: r.payload.date as string } : null;
    },
  };
  tools = await healthToolsOf({ store, workouts }, ORG);
});

const run = async (name: string, input: unknown) => (await tools.run(name, input)).content;

describe('training tools', () => {
  it('are offered beside the reading ones, without approval, and stop when someone joins the space', async () => {
    expect(tools.specs.map((s) => s.name).slice(4)).toEqual(['health_day', 'health_activities', 'health_workout_save', 'health_workout_delete', 'health_awake_save', 'health_awake_delete']);
    expect(tools.writes('health_workout_save')).toBe(false);
    mayRead = false;
    expect((await tools.run('health_workout_save', { day: DAY, start: '18:00', end: '18:15', sport: 'carrera' })).isError).toBe(true);
    expect(records.size).toBe(0);
  });

  it('a detected run, kept with the band\'s numbers, then counted and no longer proposed', async () => {
    expect(await run('health_activities', { from: DAY, to: DAY })).toContain('- 2026-12-21 18:00–18:15: carrera, 15 min, 2410 pasos, 2,11 km, pulso medio 145 (máx 150)');
    expect(await run('health_workout_save', { day: DAY, start: '18:00', end: '18:15', sport: 'Carrera' })).toMatch(/^Guardado: carrera, 2026-12-21 18:00 → 18:15, 15 min, 2,11 km, pulso medio 145/);
    const [r] = [...records.values()];
    expect(r).toMatchObject({ startsAt: '2026-12-21T17:00:00.000Z', endsAt: '2026-12-21T17:15:00.000Z', payload: { sport: 'carrera', steps: 2410, distance_m: 2110 } });
    expect(written.at(-1)!.rows.map((m) => [m.metric, m.value])).toEqual([['workout_count', 1], ['workout_minutes', 15]]);
    const out = await run('health_activities', { from: DAY, to: DAY });
    expect(out).toContain('- carrera: 1, 0 h 15 min, 2,11 km');
    expect(out).toContain('no muestra ninguna otra sesión');
  });

  it('the same start corrects it, and deleting takes it out of the totals', async () => {
    await run('health_workout_save', { day: DAY, start: '18:00', end: '18:15', sport: 'carrera' });
    await run('health_workout_save', { day: DAY, start: '18:00', end: '18:30', sport: 'fútbol', distance_m: 3000 });
    expect(records.size).toBe(1);
    const id = [...records.keys()][0]!;
    expect(records.get(id)!.payload).toMatchObject({ sport: 'fútbol', minutes: 30, distance_m: 3000 });
    expect(await run('health_workout_delete', { id })).toBe(`Borrado el entrenamiento ${id} del ${DAY}.`);
    expect(written.at(-1)).toEqual({ days: [DAY], rows: [] });
    expect((await tools.run('health_workout_delete', { id })).isError).toBe(true);
  });

  it('one past midnight ends the next day, without a pulse nobody measured', async () => {
    expect(await run('health_workout_save', { day: '2026-12-20', start: '23:30', end: '00:15', sport: 'baile' })).toContain('45 min, sin pulso medido');
    expect([...records.values()][0]!.payload).toMatchObject({ date: '2026-12-20', end: '2026-12-21 00:15', minutes: 45 });
  });

  it.each([
    [{ day: 'ayer', start: '18:00', end: '19:00', sport: 'x' }, '`day`'],
    [{ day: DAY, start: '18', end: '19:00', sport: 'x' }, '`start`'],
    [{ day: DAY, start: '18:00', end: '18:00', sport: 'x' }, '`end`'],
    [{ day: DAY, start: '18:00', end: '19:00', sport: ' ' }, '`sport`'],
    [{ day: '2999-01-01', start: '18:00', end: '19:00', sport: 'x' }, 'aún no ha empezado'],
  ])('refuses %j and keeps nothing', async (input, message) => {
    const out = await tools.run('health_workout_save', input);
    expect(out.isError).toBe(true);
    expect(out.content).toContain(message);
    expect(records.size).toBe(0);
  });

  it('the day: what is missing is said, never filled', async () => {
    expect(await run('health_day', { day: DAY })).toContain('No hay datos de salud del 2026-12-21');
    metrics = [metric(DAY, 'steps', 2410)];
    const out = await run('health_day', { day: DAY, max_hr: 190, sex: 'hombre' });
    for (const what of ['Sueño', 'Pulso en reposo', 'Recuperación', 'Esfuerzo']) expect(out).toContain(`- ${what}: faltan datos`);
  });

  it('the day: recovery after 14 nights, effort with the person\'s own numbers', async () => {
    const before = Array.from({ length: 14 }, (_, i) => night(`2026-12-${String(7 + i).padStart(2, '0')}`, 54 + (i % 3), 420 + (i % 2) * 30));
    metrics = [...before.slice(1).flat(), ...night(DAY, 50, 480)];
    expect(await run('health_day', { day: DAY })).toContain('Recuperación: faltan datos (13 de las 14 noches');
    metrics = [...before.flat(), ...night(DAY, 50, 480)];
    const out = await run('health_day', { day: DAY, max_hr: 190, sex: 'hombre' });
    expect(out).toMatch(/Recuperación: \d+ de 100/);
    expect(out).toMatch(/Esfuerzo: [\d,]+ de 21/);
    expect(await run('health_day', { day: DAY })).toContain('Esfuerzo: sin calcular');
  });
});

describe('a night corrected by its person', () => {
  const curve = (...runs: [number, number][]) => runs.map(([stage, n]) => (stage << 13).toString(16).padStart(4, '0').repeat(n)).join('');
  const last = (name: string) => written.at(-1)!.rows.find((m) => m.metric === name)?.value;
  beforeEach(() => {
    metrics = [metric(DAY, 'sleep_minutes', 420)];
    records.set('s', {
      kind: 'sleep', externalId: 's', startsAt: null, endsAt: null,
      payload: { date: DAY, time: '06:30', start: '2026-12-20 23:30', end: `${DAY} 06:30`, deep_minutes: 90, light_minutes: 240, rem_minutes: 90, awake_minutes: 0, raw: { sleepLine: curve([1, 240], [2, 90], [0, 90]) } },
    });
  });

  it('becomes awake in the metrics, is said in the day, and can be taken back', async () => {
    const out = await run('health_awake_save', { day: DAY, start: '03:30', end: '04:10' });
    expect(out).toContain('La noche queda en 6 h 20 min dormido y 0 h 40 min despierto');
    expect([last('rem_sleep_minutes'), last('awake_minutes'), last('sleep_efficiency_pct')]).toEqual([50, 40, 90.5]);
    expect(records.get('awake:2026-12-21T03:30')).toMatchObject({ kind: 'awake', startsAt: '2026-12-21T02:30:00.000Z', payload: { date: DAY } });
    expect(records.get('s')!.payload.rem_minutes).toBe(90);
    expect(await run('health_day', { day: DAY })).toContain('despierto 03:30–04:10 (id awake:2026-12-21T03:30)');
    expect(await run('health_awake_delete', { id: 'awake:2026-12-21T03:30' })).toContain('7 h 0 min dormido y 0 h 0 min despierto');
    expect((await tools.run('health_awake_delete', { id: 's' })).isError).toBe(true);
  });

  it('an hour before midnight is of the evening before', async () => {
    await run('health_awake_save', { day: DAY, start: '23:00', end: '00:15' });
    expect(records.get('awake:2026-12-20T23:00')).toBeDefined();
    expect(last('awake_minutes')).toBe(45);
  });

  it.each([
    [{ day: DAY, start: '12:00', end: '12:30' }, 'fuera de la noche'],
    [{ day: DAY, start: '23:00', end: '07:00' }, 'la noche entera'],
    [{ day: DAY, start: '03:30', end: '03:30' }, '`end`'],
    [{ day: '2026-12-19', start: '03:30', end: '04:00' }, 'ninguna noche'],
  ])('refuses %j and keeps nothing', async (input, message) => {
    const out = await tools.run('health_awake_save', input);
    expect(out).toMatchObject({ isError: true, content: expect.stringContaining(message) });
    expect(records.size).toBe(1);
  });
});
