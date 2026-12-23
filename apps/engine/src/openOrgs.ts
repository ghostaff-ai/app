// What the engine takes on its own, on the clock or from outside, never comes from an organisation that is closing
// (docs/plans/ongoing/leave-and-export.md): its queries take only those open. In a select, `openOrg('<table>')` beside
// the columns, and `.is(...ORG_IS_OPEN)`. test/closeOrganisation.db.test.ts walks them all.

export const openOrg = <T extends string>(table: T) => `open:organizations!${table}_org_id_fkey!inner(closes_on)` as const;
export const ORG_IS_OPEN = ['open.closes_on', null] as const;
