import { describe, expect, it } from 'vitest';
import type { HealthRecord } from '@ghostaff/shared/health';
import {
  healthTools,
  healthToolsOf,
  type HealthReadStore,
  type HealthSource,
  MAX_EVENT_DAYS,
  MAX_METRIC_DAYS,
  MAX_ROWS,
  type MetricRow,
  type SampleRow,
} from '../src/healthTools';
import { NO_TOOLS, TOOL_OUTPUT_LIMIT } from '../src/tools';

const MINE = 'org-mine';
const OTHER = 'org-other';

const band: HealthSource = {
  id: 'src-band',
  provider: 'veepoo',
  connected: false,
  consentedAt: '2026-12-20T13:28:50Z',
  device: { model: 'H7', firmware: '00.72.01' },
  firstDay: '2026-12-14',
  lastDay: '2026-12-21',
};
const whoop: HealthSource = { id: 'src-whoop', provider: 'whoop', connected: false, consentedAt: '2026-11-23T10:00:00Z', device: null, firstDay: '2025-01-01', lastDay: '2026-11-23' };

const H = 3_600_000;
const M = 60_000;
const sleepRecord: HealthRecord = {
  kind: 'sleep',
  externalId: 'a',
  startsAt: '2026-11-09T22:41:00.000Z',
  endsAt: '2026-11-10T06:32:00.000Z',
  payload: {
    timezone_offset: '+01:00',
    nap: false,
    score_state: 'SCORED',
    score: {
      stage_summary: {
        total_in_bed_time_milli: 7 * H + 51 * M,
        total_awake_time_milli: 35 * M,
        total_light_sleep_time_milli: 3 * H + 10 * M,
        total_slow_wave_sleep_time_milli: 1 * H + 40 * M,
        total_rem_sleep_time_milli: 2 * H + 12 * M,
      },
      sleep_performance_percentage: 90,
    },
  },
};

interface World {
  mayRead: Record<string, boolean>;
  sources: Record<string, HealthSource[]>;
  metrics: Record<string, (MetricRow & { sourceId: string })[]>;
  events: Record<string, { provider: string; record: HealthRecord }[]>;
  samples: Record<string, (SampleRow & { day: string })[]>;
}

/** An in-memory store, held to the Supabase one's conditions: every read is of one organisation, in order, at most `max + 1` rows. */
function fakeStore(world: World, calls: unknown[][] = []): HealthReadStore {
  return {
    async mayRead(orgId) {
      calls.push(['mayRead', orgId]);
      return world.mayRead[orgId] === true;
    },
    async sources(orgId) {
      calls.push(['sources', orgId]);
      return world.sources[orgId] ?? [];
    },
    async metrics(orgId, from, to, metrics, max) {
      calls.push(['metrics', orgId, from, to, metrics, max]);
      return (world.metrics[orgId] ?? [])
        .filter((r) => r.day >= from && r.day <= to && (!metrics || metrics.includes(r.metric)))
        .sort((a, b) => a.day.localeCompare(b.day) || a.metric.localeCompare(b.metric))
        .slice(0, max + 1);
    },
    async events(orgId, kind, startsFrom, startsBefore, max) {
      calls.push(['events', orgId, kind, startsFrom, startsBefore, max]);
      return (world.events[orgId] ?? [])
        .filter((e) => e.record.kind === kind && e.record.startsAt! >= startsFrom && e.record.startsAt! < startsBefore)
        .slice(0, max + 1);
    },
    async samples(orgId, day, max) {
      calls.push(['samples', orgId, day, max]);
      return (world.samples[orgId] ?? [])
        .filter((s) => s.day === day)
        .sort((a, b) => a.time.localeCompare(b.time))
        .slice(0, max + 1);
    },
  };
}

const metric = (day: string, name: string, value: number, unit: string, sourceId = band.id): MetricRow & { sourceId: string } => ({ sourceId, day, metric: name, value, unit });

function world(over: Partial<World> = {}): World {
  return {
    mayRead: { [MINE]: true, [OTHER]: true },
    sources: { [MINE]: [band], [OTHER]: [whoop] },
    metrics: {
      [MINE]: [
        metric('2026-12-19', 'steps', 0, 'count'),
        metric('2026-12-21', 'avg_hr_bpm', 85, 'bpm'),
        metric('2026-12-21', 'steps', 18944, 'count'),
        metric('2026-12-21', 'energy_kj', 3266.4, 'kJ'),
      ],
      [OTHER]: [metric('2026-12-21', 'strain', 12, 'score', whoop.id)],
    },
    events: { [MINE]: [], [OTHER]: [{ provider: 'whoop', record: sleepRecord }] },
    samples: {
      [MINE]: [
        { sourceId: band.id, day: '2026-12-21', time: '16:00', hr: 70, steps: 120, distance: null },
        { sourceId: band.id, day: '2026-12-21', time: '16:05', hr: 0, steps: 0, distance: null },
        { sourceId: band.id, day: '2026-12-21', time: '16:10', hr: 0, steps: 0, distance: null },
        { sourceId: band.id, day: '2026-12-21', time: '16:15', hr: 0, steps: 0, distance: null },
        { sourceId: band.id, day: '2026-12-21', time: '16:20', hr: 90, steps: 300, distance: null },
        { sourceId: band.id, day: '2026-12-21', time: '21:00', hr: 60, steps: 0, distance: null },
        { sourceId: band.id, day: '2026-12-21', time: '21:05', hr: 0, steps: 0, distance: null },
      ],
      [OTHER]: [{ sourceId: whoop.id, day: '2026-12-21', time: '16:00', hr: 150, steps: 999, distance: null }],
    },
    ...over,
  };
}

async function toolsFor(w: World, orgId = MINE, calls: unknown[][] = []) {
  return healthToolsOf({ store: fakeStore(w, calls) }, orgId);
}

async function call(name: string, input: unknown, w = world(), orgId = MINE) {
  const calls: unknown[][] = [];
  const t = await toolsFor(w, orgId, calls);
  const out = await t.run(name, input);
  return { ...out, calls };
}

describe('the health tools: who gets them', () => {
  it('none where the agents may not read health (a company, a space with a guest)', async () => {
    const calls: unknown[][] = [];
    const t = await toolsFor(world({ mayRead: { [MINE]: false } }), MINE, calls);
    expect(t).toBe(NO_TOOLS);
    // Its sources are never read.
    expect(calls).toEqual([['mayRead', MINE]]);
  });

  it('none in a space that keeps no health history', async () => {
    expect(await toolsFor(world({ sources: { [MINE]: [] } }))).toBe(NO_TOOLS);
  });

  it('without a place for workouts, four tools that only read, with one line for the prompt', async () => {
    const t = await toolsFor(world());
    expect(t.specs.map((s) => s.name)).toEqual(['health_sources', 'health_metrics', 'health_events', 'health_samples']);
    for (const s of t.specs) expect(t.writes(s.name)).toBe(false);
    expect(t.writes('health_delete')).toBe(true);
    expect(t.accounts).toEqual(['Salud: el histórico guardado de tu pulsera (veepoo H7), solo leer (herramientas health_*)']);
    // Not a connected account: restrictTo does not take them from an agent.
    expect(t.providerOf?.('health_metrics')).toBeUndefined();
    expect(t.stepFor('health_metrics').text).toBe('Mirando tus datos de salud');
  });

  it('asks again on every call, and stops once someone else is in the space', async () => {
    const w = world();
    const t = await toolsFor(w);
    expect((await t.run('health_sources', {})).isError).toBe(false);
    w.mayRead[MINE] = false;
    const out = await t.run('health_sources', {});
    expect(out.isError).toBe(true);
    expect(out.content).toContain('Ya no puedo leer');
  });

  it('a store failing is said as a passing failure, never as no data', async () => {
    const store = fakeStore(world());
    store.metrics = async () => {
      throw new Error('database down');
    };
    const t = await healthToolsOf({ store }, MINE);
    const out = await t.run('health_metrics', { from: '2026-12-01', to: '2026-12-21' });
    expect(out).toEqual({ content: 'No he podido leer tus datos de salud ahora. Prueba otra vez en un momento.', isError: true });
  });

  it('healthTools: none without the seam, and none (not a failed reply) when it fails', async () => {
    expect(await healthTools({}, MINE)).toBe(NO_TOOLS);
    expect(await healthTools({ healthToolsFor: async () => Promise.reject(new Error('down')) }, MINE)).toBe(NO_TOOLS);
  });

  it('an unknown tool or an input that is not an object is refused', async () => {
    expect((await call('health_delete', {})).isError).toBe(true);
    expect(await call('health_sources', 'x')).toMatchObject({ isError: true, content: 'La entrada de la herramienta tiene que ser un objeto.' });
  });
});

describe('health_sources', () => {
  it('says each source: maker, device, since when, which days, and that it is a kept history', async () => {
    const out = await call('health_sources', {});
    expect(out.isError).toBe(false);
    expect(out.content).toBe(
      [
        'Fuentes de salud de este espacio (1):',
        '- veepoo: pulsera H7 (firmware 00.72.01) · histórico guardado en Ghostaff desde 2026-12-20, enviado por su app puente · datos del 2026-12-14 al 2026-12-21',
      ].join('\n'),
    );
    // Once when offered, once for the answer: always this organisation's.
    expect(out.calls.filter((c) => c[0] === 'sources')).toEqual([['sources', MINE], ['sources', MINE]]);
  });

  it('a source without metrics yet says so', async () => {
    const out = await call('health_sources', {}, world({ sources: { [MINE]: [{ ...band, firstDay: null, lastDay: null }] } }));
    expect(out.content).toContain('sin datos diarios todavía');
  });
});

describe('health_metrics', () => {
  it('one line per day and source, the units once, the days without data said', async () => {
    const out = await call('health_metrics', { from: '2026-12-18', to: '2026-12-21' });
    expect(out.isError).toBe(false);
    expect(out.content).toBe(
      [
        'Métricas diarias de salud del 2026-12-18 al 2026-12-21 (día local de la pulsera):',
        'Unidades: avg_hr_bpm bpm · energy_kj kJ · steps count',
        '2026-12-19 veepoo: steps 0',
        '2026-12-21 veepoo: avg_hr_bpm 85 · energy_kj 3266.4 · steps 18944',
        'Sin datos: 2026-12-18, 2026-12-20.',
      ].join('\n'),
    );
    expect(out.calls.find((c) => c[0] === 'metrics')).toEqual(['metrics', MINE, '2026-12-18', '2026-12-21', null, MAX_ROWS]);
  });

  it('only the metrics asked for, and says which of them have nothing', async () => {
    const out = await call('health_metrics', { from: '2026-12-18', to: '2026-12-21', metrics: ['steps', 'hrv_ms'] });
    expect(out.content).toContain('2026-12-21 veepoo: steps 18944');
    expect(out.content).not.toContain('avg_hr_bpm');
    expect(out.content).toContain('Sin ningún dato de hrv_ms en estas fechas.');
    expect(out.calls.find((c) => c[0] === 'metrics')?.[4]).toEqual(['steps', 'hrv_ms']);
  });

  it('nothing in the range is said, never made up', async () => {
    const out = await call('health_metrics', { from: '2026-01-01', to: '2026-01-31' });
    expect(out).toMatchObject({ isError: false, content: 'No hay métricas de salud guardadas del 2026-01-01 al 2026-01-31.' });
  });

  it.each([
    [{ to: '2026-12-21' }, '`from` tiene que ser una fecha AAAA-MM-DD.'],
    [{ from: '2026-12-01', to: '2026-02-30' }, '`to` tiene que ser una fecha AAAA-MM-DD.'],
    [{ from: '2026-12-21', to: '2026-12-01' }, '`from` no puede ser después de `to`.'],
    [{ from: '2025-01-01', to: '2026-12-21' }, `Como mucho ${MAX_METRIC_DAYS} días por consulta: pide un rango más corto.`],
    [{ from: '2026-12-01', to: '2026-12-21', metrics: 'steps' }, '`metrics` tiene que ser una lista de nombres de métrica.'],
    [{ from: '2026-12-01', to: '2026-12-21', metrics: ['pasos'] }, 'No conozco la métrica pasos.'],
  ])('refuses %j', async (input, message) => {
    const out = await call('health_metrics', input);
    expect(out.isError).toBe(true);
    expect(out.content).toContain(message);
  });

  it('an unknown metric is answered with the ones there are', async () => {
    const out = await call('health_metrics', { from: '2026-12-01', to: '2026-12-21', metrics: ['pasos'] });
    expect(out.content).toContain('steps');
    expect(out.content).toContain('hrv_ms');
  });

  it('a year of every metric is cut to fit, and says how to ask for the rest', async () => {
    const many = Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)).flatMap((day) =>
      ['avg_hr_bpm', 'max_hr_bpm', 'steps', 'distance_m', 'energy_kj', 'hrv_ms'].map((m) => metric(day, m, 12345.6, 'x')),
    );
    const out = await call('health_metrics', { from: '2026-01-01', to: '2026-12-31' }, world({ metrics: { [MINE]: many } }));
    expect(out.isError).toBe(false);
    expect(out.content.length).toBeLessThanOrEqual(TOOL_OUTPUT_LIMIT);
    expect(out.content).toMatch(/…y \d+ días más que no caben: pide menos métricas o un rango más corto\./);
  });

  it('more rows than it reads at once: says where it stopped', async () => {
    const rows = Array.from({ length: MAX_ROWS + 5 }, (_, i) => metric('2026-12-21', `m${String(i).padStart(5, '0')}`, 1, 'x'));
    const w = world({ metrics: { [MINE]: rows } });
    const out = await call('health_metrics', { from: '2026-12-21', to: '2026-12-21' }, w);
    expect(out.content).toContain(`Hay más de ${MAX_ROWS} valores en estas fechas`);
  });

  it('never another organisation\'s', async () => {
    const out = await call('health_metrics', { from: '2026-12-01', to: '2026-12-31' });
    expect(out.content).not.toContain('strain');
    expect(out.calls.filter((c) => c[0] !== 'mayRead' && c[0] !== 'sources').every((c) => c[1] === MINE)).toBe(true);
  });
});

describe('health_events', () => {
  it('a sleep with its day, local times and values with units', async () => {
    const out = await call('health_events', { kind: 'sleep', from: '2026-11-10', to: '2026-11-10' }, world(), OTHER);
    expect(out.isError).toBe(false);
    expect(out.content).toBe(
      [
        'Sueños del 2026-11-10 al 2026-11-10 (1), en hora local:',
        '- 2026-11-10 whoop: 2026-11-09 23:41 → 2026-11-10 07:32 · sleep_minutes 422 min · in_bed_minutes 471 min · light_sleep_minutes 190 min · deep_sleep_minutes 100 min · rem_sleep_minutes 132 min · awake_minutes 35 min · sleep_performance_pct 90 %',
      ].join('\n'),
    );
    // Read with a day of margin each side: a sleep ending on the 10th starts on the 9th.
    expect(out.calls.find((c) => c[0] === 'events')).toEqual(['events', OTHER, 'sleep', '2026-11-09T00:00:00.000Z', '2026-11-12T00:00:00.000Z', 2000]);
  });

  it('leaves out an event whose own day is outside the range', async () => {
    const out = await call('health_events', { kind: 'sleep', from: '2026-11-09', to: '2026-11-09' }, world(), OTHER);
    expect(out.content).toBe('No hay sueños guardados del 2026-11-09 al 2026-11-09.');
  });

  it('none, with why, when no source of the space gives that kind', async () => {
    const out = await call('health_events', { kind: 'workout', from: '2026-12-01', to: '2026-12-21' });
    expect(out).toMatchObject({
      isError: false,
      content: 'No hay entrenamientos guardados del 2026-12-01 al 2026-12-21. Ninguna fuente de este espacio (veepoo) registra entrenamientos; solo los trae un histórico de: whoop, manual.',
    });
  });

  it.each([
    [{ from: '2026-12-01', to: '2026-12-21' }, '`kind` tiene que ser sleep o workout.'],
    [{ kind: 'nap', from: '2026-12-01', to: '2026-12-21' }, '`kind` tiene que ser sleep o workout.'],
    [{ kind: 'sleep', from: '2026-01-01', to: '2026-12-21' }, `Como mucho ${MAX_EVENT_DAYS} días por consulta: pide un rango más corto.`],
  ])('refuses %j', async (input, message) => {
    const out = await call('health_events', input);
    expect(out).toMatchObject({ isError: true, content: message });
  });
});

describe('health_samples', () => {
  it('each block of the day: time, heart rate, steps; three or more blocks in a row without either folded into one line', async () => {
    const out = await call('health_samples', { day: '2026-12-21' });
    expect(out.isError).toBe(false);
    expect(out.content).toBe(
      [
        'Bloques de la pulsera veepoo H7 el 2026-12-21, hora local de la pulsera (hora pulso_bpm pasos; — es sin medir):',
        '16:00 70 120',
        '16:05–16:15 sin pulso ni pasos',
        '16:20 90 300',
        '21:00 60 0',
        '21:05 — 0',
        'En este tramo: pulso medio 73 bpm (máx 90), 420 pasos.',
      ].join('\n'),
    );
    expect(out.calls.find((c) => c[0] === 'samples')).toEqual(['samples', MINE, '2026-12-21', 3000]);
  });

  it('only the part of the day asked for', async () => {
    const out = await call('health_samples', { day: '2026-12-21', from_time: '16:00', to_time: '16:10' });
    expect(out.content).toContain('16:00 70 120\n16:05 — 0\n16:10 — 0\nEn este tramo');
    expect(out.content).toContain('En este tramo: pulso medio 70 bpm (máx 70), 120 pasos.');
  });

  it('a heart rate of 0 with steps is shown as no heart rate, never as 0 bpm, and counts in no average', async () => {
    const w = world({ samples: { [MINE]: [{ sourceId: band.id, day: '2026-12-21', time: '10:00', hr: 0, steps: 50, distance: null }] } });
    const out = await call('health_samples', { day: '2026-12-21' }, w);
    expect(out.content).toContain('10:00 — 50');
    expect(out.content).toContain('En este tramo: sin pulso medido, 50 pasos.');
  });

  it('nothing that day is said', async () => {
    expect((await call('health_samples', { day: '2026-12-01' })).content).toBe('No hay bloques de la pulsera guardados el 2026-12-01.');
  });

  it.each([
    [{}, '`day` tiene que ser una fecha AAAA-MM-DD.'],
    [{ day: '2026-12-21', from_time: '25:00' }, '`from_time` tiene que ser una hora HH:MM.'],
    [{ day: '2026-12-21', from_time: '18:00', to_time: '16:00' }, '`from_time` no puede ser después de `to_time`.'],
  ])('refuses %j', async (input, message) => {
    expect(await call('health_samples', input)).toMatchObject({ isError: true, content: message });
  });

  it('never another organisation\'s', async () => {
    const out = await call('health_samples', { day: '2026-12-21' });
    expect(out.content).not.toContain('150');
  });
});
