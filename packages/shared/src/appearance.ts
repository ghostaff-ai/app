// How an agent's ghost is dressed (docs/plans/ongoing/ghost-creator.md): one base ghost and the parts it wears, at
// most one in each slot. The one list of parts, read by the creator screen, the main agent's settings tool and the
// app's renderer; the database keeps the same list in public.ghost_parts, and apps/engine/test/ghostParts.db.test.ts
// fails when the two differ. A new part is a line here, a row there and its model in apps/mobile/assets/ghosts/parts/.

// Three slots, no more (Álvaro, 2026-12-20): a badge goes at the neck, a pocket on the body.
export const APPEARANCE_SLOTS = ['head', 'neck', 'body'] as const;
export type AppearanceSlot = (typeof APPEARANCE_SLOTS)[number];

/** Each slot as people read it, in Spanish. */
export const APPEARANCE_SLOT_NAMES: Record<AppearanceSlot, string> = { head: 'Cabeza', neck: 'Cuello', body: 'Cuerpo' };

/** Every part there is: its slot and its name in Spanish, in the order the screen shows them. */
export const APPEARANCE_PARTS = {
  bun: { slot: 'head', name: 'Moño' },
  beret: { slot: 'head', name: 'Boina' },
  headphones: { slot: 'head', name: 'Cascos' },
  'collar-tie': { slot: 'neck', name: 'Cuello y corbata' },
  scarf: { slot: 'neck', name: 'Bufanda' },
  badge: { slot: 'neck', name: 'Acreditación' },
  jacket: { slot: 'body', name: 'Chaqueta' },
  pocket: { slot: 'body', name: 'Bolsillo' },
} as const satisfies Record<string, { slot: AppearanceSlot; name: string }>;
export type AppearancePart = keyof typeof APPEARANCE_PARTS;

/** A dressed ghost (agents.appearance): the part it wears in each slot; a slot left out wears nothing. */
export interface AgentAppearance {
  parts: Partial<Record<AppearanceSlot, AppearancePart>>;
}

export const isAppearancePart = (v: unknown): v is AppearancePart => typeof v === 'string' && Object.prototype.hasOwnProperty.call(APPEARANCE_PARTS, v);

/** The parts that go in one slot, in the screen's order. */
export const partsOfSlot = (slot: AppearanceSlot): AppearancePart[] =>
  (Object.keys(APPEARANCE_PARTS) as AppearancePart[]).filter((p) => APPEARANCE_PARTS[p].slot === slot);

/**
 * A part in the «chest» slot that lived one day (2026-12-20): only the badge or the pocket was ever there, and each
 * now has its own slot (neck, body). Stored looks, old builds and saved «Deshacer» inputs may still name it; the
 * database's set_agent_appearance takes the same two.
 */
export const chestPart = (v: unknown): 'badge' | 'pocket' | null => (v === 'badge' || v === 'pocket' ? v : null);

/**
 * agents.appearance as stored, read tolerantly: null (or anything that is not an object) is no appearance, so the
 * agent is drawn as its own ghost, as before. A slot or part this build doesn't know, or a part in the wrong slot,
 * is left off, so a newer app's parts never break an older one.
 */
export function appearanceFrom(raw: unknown): AgentAppearance | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const stored = (raw as { parts?: unknown }).parts;
  const parts: AgentAppearance['parts'] = {};
  if (typeof stored === 'object' && stored !== null && !Array.isArray(stored)) {
    for (const slot of APPEARANCE_SLOTS) {
      const part = (stored as Record<string, unknown>)[slot];
      if (isAppearancePart(part) && APPEARANCE_PARTS[part].slot === slot) parts[slot] = part;
    }
    const chest = chestPart((stored as Record<string, unknown>).chest);
    if (chest && !parts[APPEARANCE_PARTS[chest].slot]) parts[APPEARANCE_PARTS[chest].slot] = chest;
  }
  return { parts };
}

/** What a dressed ghost wears, in words: «Boina y bufanda», or «Nada encima». */
export function appearanceWords(a: AgentAppearance): string {
  const names = APPEARANCE_SLOTS.flatMap((s) => (a.parts[s] ? [APPEARANCE_PARTS[a.parts[s]].name] : []));
  if (!names.length) return 'Nada encima';
  const words = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}
