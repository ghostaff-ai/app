// How Dirección grows (docs/plans/ongoing/direccion-goes-after-you.md, «Two measures», decision 8): two bars, what it knows and what
// the team does alone, and one level from both. Only things that are there count (space_growth), one each: no points,
// nothing to earn by tapping.

/** What a space has, as whoever asks may see it. */
export interface GrowthCounts {
  /** «Lo que sabe»: notes in its memory, outside accounts that work, ways in done by hand. */
  notes: number;
  accounts: number;
  ways: number;
  /** «Lo que hace solo»: agents besides Dirección, scheduled tasks and questions running, kinds of decision taken alone. */
  agents: number;
  routines: number;
  rules: number;
}

/** A space's counts as one person reads them, and whether that person wants the level and its bars at all. */
export interface SpaceGrowth {
  counts: GrowthCounts;
  shown: boolean;
}

export interface GrowthBar {
  /** Everything it counts. */
  count: number;
  /** The steps climbed: the first takes one thing, and each one more than the last. */
  step: number;
  /** How much of the next step is done, 0 to 1. */
  share: number;
  /** How many more things climb it. */
  left: number;
}

export type GrowthMeasure = 'knows' | 'does';

export interface Growth {
  /** One from the start, and one more for each step of either bar. */
  level: number;
  knows: GrowthBar;
  does: GrowthBar;
}

export const GROWTH_NAMES: Record<GrowthMeasure, string> = { knows: 'Lo que sabe', does: 'Lo que hace solo' };

/** The things that take a bar to step n: 1, 3, 6, 10… */
const needed = (step: number) => (step * (step + 1)) / 2;

export function growthBar(count: number): GrowthBar {
  let step = 0;
  while (needed(step + 1) <= count) step += 1;
  const from = needed(step);
  const to = needed(step + 1);
  return { count, step, share: (count - from) / (to - from), left: to - count };
}

export function growthOf(c: GrowthCounts): Growth {
  const knows = growthBar(c.notes + c.accounts + c.ways);
  const does = growthBar(c.agents + c.routines + c.rules);
  return { level: 1 + knows.step + does.step, knows, does };
}

/** What a bar grew by between two looks, the bigger first; none when nothing did (a thing removed is never told). */
export function growthGains(before: Growth, now: Growth): Array<{ measure: GrowthMeasure; by: number }> {
  return (['knows', 'does'] as const)
    .map((measure) => ({ measure, by: now[measure].count - before[measure].count }))
    .filter((g) => g.by > 0)
    .sort((a, b) => b.by - a.by);
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`;
const listed = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`);

/** What a bar is made of, in words («12 notas y 2 cuentas conectadas»); null when it has nothing yet. */
export function growthParts(c: GrowthCounts, measure: GrowthMeasure): string | null {
  const parts: Array<[number, string, string]> =
    measure === 'knows'
      ? [
          [c.notes, 'nota', 'notas'],
          [c.accounts, 'cuenta conectada', 'cuentas conectadas'],
          [c.ways, 'forma de contarle cosas', 'formas de contarle cosas'],
        ]
      : [
          [c.agents, 'agente', 'agentes'],
          [c.routines, 'tarea programada', 'tareas programadas'],
          [c.rules, 'tipo de decisión que toma solo', 'tipos de decisión que toma solo'],
        ];
  return listed(parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many))) || null;
}
