// A day of a band as an agent's panel (docs/plans/ongoing/wearables.md, Panel): what Salud shows, worked out here from
// the kept numbers and never by the model. The blocks are written as a record's file writes them (record/blocks.ts).
// The same day always gives the same shape: what isn't measured is a dash that says what is missing, never a 0.
// Titles don't change with the day, so the app knows a widget from one day to the next.

import { mean, minuteOfDay, type PulseBlock, realPulse, sd } from './pulse';
import type { HealthRecord } from './metrics';
import { EFFORT_MAX, RECOVERY_MIN_NIGHTS } from './training';
import { veepooNight } from './veepoo';

type Block = Record<string, unknown>;

/** The stages in the order they are drawn, the deepest at the bottom. */
export const STAGES = ['Despierto', 'REM', 'Ligero', 'Profundo'] as const;
export type Stage = (typeof STAGES)[number];

export interface NightStages {
  /** Local, HH:MM. */
  start: string;
  spans: { stage: Stage; minutes: number }[];
}

/** Veepoo's stage by the three highest bits of a minute of the curve; 3 is lying awake. */
const VEEPOO_STAGES: Stage[] = ['Profundo', 'Ligero', 'REM', 'Despierto', 'Despierto'];
/** How far the curve may be from the night's own times or minutes and still be drawn. */
const CURVE_TOLERANCE = 5;

/**
 * A Veepoo `sleep` record's curve (`raw.sleepLine`, four hexadecimal digits a minute) as its stages one after another.
 * Null when it can't be read or doesn't add up to the record's own minutes: a night is drawn right or not at all.
 */
export function veepooStages(payload: Record<string, unknown>): NightStages | null {
  const raw = payload.raw as { sleepLine?: unknown } | null | undefined;
  const line = raw?.sleepLine;
  if (typeof line !== 'string' || !line || !/^([0-9a-f]{4})+$/i.test(line)) return null;
  const spans: NightStages['spans'] = [];
  const total: Record<Stage, number> = { Despierto: 0, REM: 0, Ligero: 0, Profundo: 0 };
  for (let i = 0; i < line.length; i += 4) {
    const stage = VEEPOO_STAGES[parseInt(line.slice(i, i + 4), 16) >> 13];
    if (!stage) return null;
    total[stage] += 1;
    const last = spans.at(-1);
    if (last?.stage === stage) last.minutes += 1;
    else spans.push({ stage, minutes: 1 });
  }
  const { start, end } = payload;
  if (typeof start !== 'string' || typeof end !== 'string') return null;
  const lasted = (Date.parse(`${end.replace(' ', 'T')}:00Z`) - Date.parse(`${start.replace(' ', 'T')}:00Z`)) / 60_000;
  const off = (a: number, b: unknown) => typeof b !== 'number' || Math.abs(a - b) > CURVE_TOLERANCE;
  if (off(line.length / 4, lasted) || off(total.Profundo, payload.deep_minutes) || off(total.Ligero, payload.light_minutes) || off(total.REM, payload.rem_minutes) || off(total.Despierto, payload.awake_minutes)) return null;
  return { start: start.slice(11), spans };
}

/** A day's Veepoo `sleep` records as one night's stages, awake between stretches. Null when any stretch can't be drawn. */
export function veepooNightStages(records: HealthRecord[]): NightStages | null {
  const night = veepooNight(records);
  const spans: NightStages['spans'] = [];
  for (const { record, awakeBefore } of night) {
    const stages = veepooStages(record.payload);
    if (!stages) return null;
    const between: NightStages['spans'] = awakeBefore > 0 ? [{ stage: 'Despierto', minutes: awakeBefore }] : [];
    for (const s of [...between, ...stages.spans]) {
      const last = spans.at(-1);
      if (last?.stage === s.stage) last.minutes += s.minutes;
      else spans.push({ ...s });
    }
  }
  return night.length > 0 ? { start: night[0]!.start.slice(11), spans } : null;
}

export interface PanelSession {
  sport: string;
  /** HH:MM–HH:MM. */
  when: string;
  minutes: number;
  /** Seen in the band's data, and not confirmed by its person yet. */
  detected: boolean;
}

export interface PanelInput {
  day: string;
  /** Each day's metrics by name, up to and including `day`. */
  days: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** The day's 5-minute blocks, in order. */
  blocks: readonly PulseBlock[];
  stages: NightStages | null;
  /** Each day's effort, those that could be worked out. */
  effort: ReadonlyMap<string, number>;
  /** Why there is no effort for the day, in a few words. */
  noEffort: string;
  recovery: number | null;
  /** Nights before this one with both numbers recovery needs. */
  nightsBefore: number;
  /** Of the day. */
  sessions: PanelSession[];
  /** Confirmed minutes by sport, of the month so far. */
  month: { sport: string; minutes: number }[];
}

/** The hours the sleep ring is filled by: the middle of the 7 to 9 an adult is advised (NSF, 2015). */
const SLEEP_REFERENCE = 480;
/** Closer than this to one's own usual, in standard deviations, is «igual». */
const SAME = 0.5;
/** Pulse of a day, averaged: 144 points, under a block's limit. */
const PULSE_EVERY = 10;
const DASH = '—';

const round1 = (n: number) => Math.round(n * 10) / 10;
const capital = (s: string) => s.charAt(0).toLocaleUpperCase('es') + s.slice(1);

export function hoursText(minutes: number): string {
  const m = Math.round(minutes);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** Where a value is among a day's own usual ones; null until there are enough nights to know them. */
function moved(value: number | undefined, before: number[], better: 'higher' | 'lower', floor: number): Block {
  if (value === undefined || before.length < RECOVERY_MIN_NIGHTS) return {};
  const z = (value - mean(before)) / Math.max(sd(before), floor);
  if (Math.abs(z) < SAME) return { cambio: 'igual', tono: 'normal' };
  return { cambio: z > 0 ? 'sube' : 'baja', tono: z > 0 === (better === 'higher') ? 'bien' : 'atencion' };
}

const level = (value: number | undefined, middle: number, good: number): Block => (value === undefined ? {} : { nivel: value >= good ? 3 : value >= middle ? 2 : 1 });
const look = (tamano: string, color: string, more: Block = {}): Block => ({ aspecto: { tamano, estilo: 'claro', color, ...more } });

/** A day's panel, as the blocks of a record's file. */
export function healthPanel(p: PanelInput): Block[] {
  const today = p.days.get(p.day) ?? new Map<string, number>();
  const past = [...p.days.keys()].filter((d) => d < p.day).sort();
  const of = (name: string) => past.map((d) => p.days.get(d)!.get(name)).filter((n): n is number => n !== undefined);
  const restorative = (d: ReadonlyMap<string, number>) => {
    const [deep, rem] = [d.get('deep_sleep_minutes'), d.get('rem_sleep_minutes')];
    return deep === undefined || rem === undefined ? undefined : deep + rem;
  };
  const slept = today.get('sleep_minutes');
  const resting = today.get('resting_hr_bpm');
  const nights = of('sleep_minutes');
  const effort = p.effort.get(p.day);
  const enough = nights.length >= RECOVERY_MIN_NIGHTS;
  const against = enough ? 'frente a tus 30 últimas noches' : `lo normal tuyo, con ${RECOVERY_MIN_NIGHTS} noches (van ${nights.length})`;
  const minutes = (n: number | undefined) => (n === undefined ? DASH : hoursText(n));

  const missing = Math.max(0, RECOVERY_MIN_NIGHTS - p.nightsBefore);
  const out: Block[] = [
    {
      tipo: 'medidores',
      titulo: 'Resumen',
      medidores: [
        { etiqueta: 'Sueño', valor: slept ?? null, maximo: SLEEP_REFERENCE, color: 'celeste', ...(slept === undefined ? { detalle: 'sin sueño medido' } : { texto: hoursText(slept), detalle: 'de 8 h' }) },
        p.recovery === null
          ? { etiqueta: 'Recuperación', valor: null, maximo: 100, color: 'turquesa', detalle: slept === undefined || resting === undefined ? 'falta la noche' : missing === 1 ? 'falta 1 noche' : `faltan ${missing} noches` }
          : { etiqueta: 'Recuperación', valor: p.recovery, maximo: 100, unidad: '%', color: 'turquesa', tono: p.recovery >= 67 ? 'bien' : p.recovery >= 34 ? 'normal' : 'atencion', detalle: 'estimada' },
        { etiqueta: 'Esfuerzo', valor: effort ?? null, maximo: EFFORT_MAX, color: 'violeta', detalle: effort === undefined ? p.noEffort : `de ${EFFORT_MAX}` },
      ],
      aspecto: { tamano: 'mediano', estilo: 'color', color: 'tinta', fijado: true },
    },
    {
      tipo: 'desglose',
      titulo: 'Sueño',
      comparado: against,
      filas: [
        { etiqueta: 'Horas dormidas', valor: minutes(slept), ...level(slept, 360, 420) },
        { etiqueta: 'Eficiencia', valor: today.has('sleep_efficiency_pct') ? `${Math.round(today.get('sleep_efficiency_pct')!)} %` : DASH, ...level(today.get('sleep_efficiency_pct'), 75, 85) },
        { etiqueta: 'Profundo y REM', valor: minutes(restorative(today)), ...moved(restorative(today), past.map((d) => restorative(p.days.get(d)!)).filter((n): n is number => n !== undefined), 'higher', 15) },
        { etiqueta: 'Despierto', valor: minutes(today.get('awake_minutes')), ...moved(today.get('awake_minutes'), of('awake_minutes'), 'lower', 10) },
      ],
      ...look('mediano', 'celeste'),
    },
  ];
  if (p.stages) {
    const total = (s: Stage) => p.stages!.spans.filter((x) => x.stage === s).reduce((sum, x) => sum + x.minutes, 0);
    out.push({
      tipo: 'tramos',
      titulo: 'Fases del sueño',
      inicio: p.stages.start,
      carriles: STAGES.map((s) => ({ nombre: s, detalle: hoursText(total(s)) })),
      tramos: p.stages.spans.map((s) => [s.stage, s.minutes]),
      ...look('mediano', 'violeta'),
    });
  }
  out.push({
    tipo: 'desglose',
    titulo: 'De qué sale la recuperación',
    comparado: against,
    filas: [
      { etiqueta: 'Pulso en reposo', valor: resting === undefined ? DASH : `${resting} lpm`, ...moved(resting, of('resting_hr_bpm'), 'lower', 2) },
      { etiqueta: 'Horas dormidas', valor: minutes(slept), ...moved(slept, nights, 'higher', 30) },
    ],
    ...look('mediano', 'turquesa'),
  });

  const beats = new Map<number, number[]>();
  for (const b of realPulse(p.blocks)) {
    if (!b.hr) continue;
    const at = Math.floor(minuteOfDay(b.time) / PULSE_EVERY) * PULSE_EVERY;
    beats.set(at, [...(beats.get(at) ?? []), b.hr]);
  }
  if (beats.size >= 2) {
    const all = [...beats.values()].flat();
    out.push({
      tipo: 'serie',
      titulo: 'Pulso del día',
      unidad: 'lpm',
      destacado: `${Math.min(...all)}–${Math.max(...all)} lpm`,
      nota: `Media ${Math.round(mean(all))}`,
      puntos: [...beats].sort(([a], [b]) => a - b).map(([m, hrs]) => [`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, Math.round(mean(hrs))]),
      ...look('mediano', 'rosa', { grafico: 'area' }),
    });
  }

  // One the band saw and nobody has confirmed is a question. No state: a done one would be crossed out.
  if (p.sessions.length) {
    out.push({
      tipo: 'lista',
      titulo: 'Deporte del día',
      elementos: p.sessions.slice(0, 20).map((s) => ({ titulo: s.detected ? `¿${capital(s.sport)}?` : capital(s.sport), detalle: `${s.when.slice(0, 5)} · ${hoursText(s.minutes)}` })),
      ...look('mediano', 'azul'),
    });
  }

  // How each measure has gone, up to this day. A line says its change, so the last point must be this day's.
  const upTo = [...past, p.day];
  const series = (titulo: string, unidad: string | null, value: (d: string) => number | undefined, color: string, bars: boolean, normal?: [number, number], destacado?: string) => {
    const puntos = upTo.flatMap((d) => (value(d) === undefined ? [] : [[d, value(d)!]]));
    if (puntos.length < 2 || value(p.day) === undefined) return;
    out.push({ tipo: 'serie', titulo, ...(unidad ? { unidad } : {}), ...(normal ? { normal } : {}), ...(destacado ? { destacado } : {}), puntos, ...look(bars ? 'mediano' : 'pequeno', color, { grafico: bars ? 'barras' : 'lineas' }) });
  };
  const metric = (name: string) => (d: string) => p.days.get(d)?.get(name);
  const usual = (xs: number[], floor: number): [number, number] | undefined => (xs.length < RECOVERY_MIN_NIGHTS ? undefined : [round1(mean(xs) - Math.max(sd(xs), floor)), round1(mean(xs) + Math.max(sd(xs), floor))]);
  series('Pulso en reposo', 'lpm', metric('resting_hr_bpm'), 'rosa', false, usual(of('resting_hr_bpm'), 1));
  series('Horas dormidas', 'h', (d) => (metric('sleep_minutes')(d) === undefined ? undefined : round1(metric('sleep_minutes')(d)! / 60)), 'celeste', false, usual(nights.map((n) => n / 60), 0.25), slept === undefined ? undefined : hoursText(slept));
  series('Esfuerzo por día', null, (d) => p.effort.get(d), 'violeta', true);
  series('Pasos', 'pasos', metric('steps'), 'turquesa', true);
  if (p.month.length >= 2) {
    out.push({ tipo: 'barras', titulo: 'Deporte del mes', unidad: 'min', barras: [...p.month].sort((a, b) => b.minutes - a.minutes).slice(0, 12).map((m) => ({ etiqueta: capital(m.sport), valor: m.minutes })), ...look('mediano', 'azul', { grafico: 'horizontales' }) });
  } else if (p.month.length === 1) {
    out.push({ tipo: 'cifra', titulo: 'Deporte del mes', valor: p.month[0]!.minutes, unidad: 'min', periodo: p.month[0]!.sport, ...look('pequeno', 'azul') });
  }
  return out;
}
