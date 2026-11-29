// The way in (docs/plans/ongoing/welcome-and-spaces.md): your name, what it's
// for, the company's name (a company only), then the AI the agents run on.

export type Purpose = 'personal' | 'company';

/**
 * How many steps the way in has: three for you, four for a company. Before
 * choosing, the longer way: the bar may get shorter once «Para mí» is picked,
 * but it never grows under someone half-way through.
 */
export function stepsFor(purpose: Purpose | null): number {
  return purpose === 'personal' ? 3 : 4;
}
