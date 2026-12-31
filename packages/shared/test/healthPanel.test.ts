import { describe, expect, it } from 'vitest';
import { blockTitle } from '../src/blocks';
import { healthPanel, hoursText, type HealthRecord, type PanelInput, veepooNightMinutes, veepooNightStages, veepooStages } from '../src/health';
import { photoDayOf, photoDayPath, readPhoto, writePhotoDay } from '../src/record/photo';

// A day of a band as its panel (docs/plans/ongoing/wearables.md, Panel).

const DAY = '2027-01-20';
const day = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const night = (sleep: number, resting: number) => new Map(Object.entries({ sleep_minutes: sleep, deep_sleep_minutes: 80, rem_sleep_minutes: 100, light_sleep_minutes: sleep - 180, awake_minutes: 20, sleep_efficiency_pct: 94, resting_hr_bpm: resting, steps: 8000 }));

const empty: PanelInput = { day: DAY, days: new Map([[DAY, new Map([['steps', 4000]])]]), blocks: [], stages: null, effort: new Map(), noEffort: 'falta la noche', recovery: null, nightsBefore: 0, sessions: [], month: [] };
const full: PanelInput = {
  ...empty,
  days: new Map([[DAY, night(405, 49)], ...Array.from({ length: 20 }, (_, i) => [day(i + 1), night(430 + (i % 3) * 20, 54 + (i % 3))] as const)]),
  blocks: Array.from({ length: 100 }, (_, i) => ({ time: `${String(Math.floor(i / 12)).padStart(2, '0')}:${String((i % 12) * 5).padStart(2, '0')}`, hr: 50 + (i % 20), steps: 0 })),
  stages: { start: '23:50', spans: [{ stage: 'Ligero', minutes: 225 }, { stage: 'Profundo', minutes: 80 }, { stage: 'Despierto', minutes: 20 }, { stage: 'REM', minutes: 100 }] },
  effort: new Map([[day(1), 9.1], [DAY, 12.4]]),
  recovery: 78,
  nightsBefore: 20,
  sessions: [{ sport: 'carrera', when: '18:00–18:40', minutes: 40, detected: false }, { sport: 'caminata', when: '12:00–12:25', minutes: 25, detected: true }],
  month: [{ sport: 'pesas', minutes: 60 }, { sport: 'carrera', minutes: 184 }],
};
const drawn = (p: PanelInput) => {
  const read = readPhoto(writePhotoDay(healthPanel(p)));
  expect(read.skipped).toEqual([]);
  return Object.fromEntries(read.blocks.map((b) => [blockTitle(b), b])) as Record<string, (typeof read.blocks)[number]>;
};

describe('healthPanel', () => {
  it('a full day is drawn whole, within the limits of a photo', () => {
    const b = drawn(full);
    expect(Object.keys(b)).toEqual(['Resumen', 'Sueño', 'Fases del sueño', 'De qué sale la recuperación', 'Pulso del día', 'Deporte del día', 'Pulso en reposo', 'Horas dormidas', 'Esfuerzo por día', 'Pasos', 'Deporte del mes']);
    expect(b.Resumen).toMatchObject({ gauges: [{ value: 405, text: '6 h 45' }, { value: 78, tone: 'good' }, { value: 12.4, max: 21 }] });
    expect(b['Sueño']).toMatchObject({ readings: [{ value: '6 h 45', level: 2 }, { value: '94 %', level: 3 }, { value: '3 h 00', move: 'same' }, { value: '20 min', move: 'same' }] });
    // A lower resting pulse is good; less sleep is not.
    expect(b['De qué sale la recuperación']).toMatchObject({ readings: [{ value: '49 lpm', move: 'down', tone: 'good' }, { move: 'down', tone: 'watch' }] });
    expect(b['Fases del sueño']).toMatchObject({ start: '23:50', lanes: [{ label: 'Despierto', detail: '20 min' }, { detail: '1 h 40' }, { detail: '3 h 45' }, { detail: '1 h 20' }] });
    expect(b['Pulso del día']).toMatchObject({ said: '50–69 lpm' });
    expect(b['Deporte del día']).toMatchObject({ items: [{ title: 'Carrera', detail: '18:00 · 40 min', state: null }, { title: '¿Caminata?' }] });
  });

  it('without data it says what is missing, never a 0', () => {
    const b = drawn(empty);
    expect(Object.keys(b)).toEqual(['Resumen', 'Sueño', 'De qué sale la recuperación']);
    expect(b.Resumen).toMatchObject({ gauges: [{ value: null, detail: 'sin sueño medido' }, { value: null, detail: 'falta la noche' }, { value: null, detail: 'falta la noche' }] });
    expect(b['Sueño']).toMatchObject({ readings: [{ value: '—', level: null }, { value: '—' }, { value: '—' }, { value: '—' }] });
  });

  it('the first nights say how many are left before recovery, and compare with nothing', () => {
    const b = drawn({ ...empty, days: new Map([[DAY, night(405, 50)], [day(1), night(420, 52)]]), nightsBefore: 1 });
    expect(b.Resumen).toMatchObject({ gauges: [{ value: 405 }, { value: null, detail: 'faltan 13 noches' }, {}] });
    expect(b['De qué sale la recuperación']).toMatchObject({ against: 'lo normal tuyo, con 14 noches (van 1)', readings: [{ move: null }, { move: null }] });
    expect(b['Pulso en reposo']).not.toHaveProperty('normal');
  });
});

describe('veepooStages', () => {
  const curve = (...runs: [number, number][]) => runs.map(([stage, n]) => (stage << 13).toString(16).padStart(4, '0').repeat(n)).join('');
  const payload = { start: '2027-01-19 23:50', end: '2027-01-20 01:50', deep_minutes: 40, light_minutes: 60, rem_minutes: 10, awake_minutes: 10, raw: { sleepLine: curve([4, 5], [1, 60], [0, 40], [2, 10], [3, 5]) } };

  it('reads the curve as stages one after another', () => {
    expect(veepooStages(payload)).toEqual({
      start: '23:50',
      spans: [{ stage: 'Despierto', minutes: 5 }, { stage: 'Ligero', minutes: 60 }, { stage: 'Profundo', minutes: 40 }, { stage: 'REM', minutes: 10 }, { stage: 'Despierto', minutes: 5 }],
    });
  });

  it('draws nothing when the curve doesn’t add up to the night', () => {
    expect(veepooStages({ ...payload, end: '2027-01-20 03:50' })).toBeNull();
    expect(veepooStages({ ...payload, deep_minutes: 80 })).toBeNull();
    expect(veepooStages({ ...payload, raw: { sleepLine: 'e000' } })).toBeNull();
    expect(veepooStages({ ...payload, raw: { sleepLine: 'xx' } })).toBeNull();
    expect(veepooStages({ ...payload, raw: null })).toBeNull();
  });

  it('joins a night in two stretches, awake in between, and leaves the nap out', () => {
    const record = (p: Record<string, unknown>): HealthRecord => ({ kind: 'sleep', externalId: String(p.start), startsAt: null, endsAt: null, payload: p });
    const again = { start: '2027-01-20 02:15', end: '2027-01-20 02:45', deep_minutes: 0, light_minutes: 30, rem_minutes: 0, awake_minutes: 0, raw: { sleepLine: curve([1, 30]) } };
    const nap = { ...again, start: '2027-01-20 16:00', end: '2027-01-20 16:30' };
    const spans = veepooStages(payload)!.spans;
    expect(veepooNightStages([record(nap), record(again), record(payload)])).toEqual({
      start: '23:50',
      spans: [...spans.slice(0, -1), { stage: 'Despierto', minutes: 30 }, { stage: 'Ligero', minutes: 30 }],
      said: 0,
    });
    // Awake from the last light minutes into the gap: only what the band had as sleep is the person's word.
    const awake = (start: string, end: string): HealthRecord => ({ kind: 'awake', externalId: `awake:${start}`, startsAt: null, endsAt: null, payload: { date: '2027-01-20', start, end } });
    const told = [record(payload), record(again), awake('2027-01-20 01:35', '2027-01-20 02:00'), awake('2027-01-19 23:40', '2027-01-20 00:05')];
    expect(veepooNightStages(told)).toMatchObject({ said: 20, spans: [{ stage: 'Despierto', minutes: 15 }, { stage: 'Ligero', minutes: 50 }, { stage: 'Profundo', minutes: 40 }, { stage: 'Despierto', minutes: 40 }, { stage: 'Ligero', minutes: 30 }] });
    expect(veepooNightMinutes(told)).toEqual({ deep: 40, light: 80, rem: 0, awake: 55 });
    expect(veepooNightMinutes(told.slice(0, 2))).toEqual({ deep: 40, light: 90, rem: 10, awake: 35 });
    expect(veepooNightStages([record(payload), record({ ...again, raw: null })])).toBeNull();
    expect(veepooNightStages([])).toBeNull();
  });
});

it('hours are said the short way', () => {
  expect([hoursText(45), hoursText(60), hoursText(405.4)]).toEqual(['45 min', '1 h 00', '6 h 45']);
});

it('a day’s file is known by its path, only with a real date', () => {
  expect(photoDayOf(photoDayPath('salud', DAY).slice('agentes/'.length))).toEqual({ slug: 'salud', day: DAY });
  expect(photoDayOf('salud/dias/2027-02-30.yaml')).toBeNull();
  expect(photoDayOf('salud/foto.yaml')).toBeNull();
});
