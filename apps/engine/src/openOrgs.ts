// What the engine takes on its own, on the clock or from outside, never comes from an organisation that is closing
// (docs/plans/ongoing/leave-and-export.md): its queries take only those open. In a select, `openOrg('<table>')` beside
// the columns, and `.is(...ORG_IS_OPEN)`. What puts an agent to work, or sends anything to an AI, uses `workingOrg` and
// `.is(...AGENTS_MAY_WORK)` instead: open, and not one where everybody took back their permission for the AI
// (docs/plans/ongoing/public-release.md). test/closeOrganisation.db.test.ts walks them all.

export const openOrg = <T extends string>(table: T) => `open:organizations!${table}_org_id_fkey!inner(closes_on)` as const;
export const ORG_IS_OPEN = ['open.closes_on', null] as const;

export const workingOrg = <T extends string>(table: T) => `working:organizations!${table}_org_id_fkey!inner(agents_may_work)` as const;
export const AGENTS_MAY_WORK = ['working.agents_may_work', true] as const;
