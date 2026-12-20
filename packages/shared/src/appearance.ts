// How an agent's ghost is dressed (docs/plans/ongoing/ghost-creator.md): one base ghost and the parts it wears, at
// most one in each slot. The parts there are live in one place, public.ghost_parts (listGhostParts): the creator
// screen, the main agent's settings tool, the app's renderer and set_agent_appearance all read it, and each part's
// model is downloaded from the public bucket `ghost-parts` when it is first worn. A new part is a row there and its
// file in supabase/storage/ghost-parts/ (scripts/ghost-parts.sh), with no new build of the app.

// Three slots, no more (Álvaro, 2026-12-20): a badge goes at the neck, a pocket on the body.
export const APPEARANCE_SLOTS = ['head', 'neck', 'body'] as const;
export type AppearanceSlot = (typeof APPEARANCE_SLOTS)[number];

/** Each slot as people read it, in Spanish. */
export const APPEARANCE_SLOT_NAMES: Record<AppearanceSlot, string> = { head: 'Cabeza', neck: 'Cuello', body: 'Cuerpo' };

export const isAppearanceSlot = (v: unknown): v is AppearanceSlot => typeof v === 'string' && (APPEARANCE_SLOTS as readonly string[]).includes(v);

/** A part's id in public.ghost_parts: lowercase words joined by '-' («collar-tie»). */
export type AppearancePart = string;
const PART_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isPartId = (v: unknown): v is AppearancePart => typeof v === 'string' && PART_ID.test(v);

/** The public bucket the parts' models are downloaded from. */
export const GHOST_PARTS_BUCKET = 'ghost-parts';

/** A part there is (a row of public.ghost_parts). */
export interface GhostPart {
  part: AppearancePart;
  slot: AppearanceSlot;
  /** As people read it, in Spanish. */
  name: string;
  /** Its model in GHOST_PARTS_BUCKET, named after its content: <part>-<sha256's first 12>.glb. */
  model: string;
  /** The model's size, to tell a whole download from a cut one. */
  bytes: number;
}

/**
 * public.ghost_parts' rows, read tolerantly and in their order: a row in a slot this build doesn't know (a later
 * fourth slot) or that is malformed is left off, never a crash.
 */
export function ghostPartsFrom(rows: unknown): GhostPart[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r: Record<string, unknown> | null) => {
    if (typeof r !== 'object' || r === null) return [];
    const { part, slot, name, model, model_bytes: bytes } = r;
    if (!isPartId(part) || !isAppearanceSlot(slot) || typeof name !== 'string' || !name.trim()) return [];
    if (typeof model !== 'string' || !model.startsWith(`${part}-`) || !model.endsWith('.glb')) return [];
    if (typeof bytes !== 'number' || !(bytes > 0)) return [];
    return [{ part, slot, name, model, bytes }];
  });
}

/** A dressed ghost (agents.appearance): the part it wears in each slot; a slot left out wears nothing. */
export interface AgentAppearance {
  parts: Partial<Record<AppearanceSlot, AppearancePart>>;
}

/** The parts that go in one slot, in the screen's order. */
export const partsOfSlot = (parts: readonly GhostPart[], slot: AppearanceSlot): GhostPart[] => parts.filter((p) => p.slot === slot);

/**
 * A part in the «chest» slot that lived one day (2026-12-20): only the badge or the pocket was ever there, and each
 * now has its own slot (neck, body). Stored looks, old builds and saved «Deshacer» inputs may still name it; the
 * database's set_agent_appearance takes the same two.
 */
const CHEST_PARTS = { badge: 'neck', pocket: 'body' } as const satisfies Record<string, AppearanceSlot>;
export const chestPart = (v: unknown): { part: keyof typeof CHEST_PARTS; slot: AppearanceSlot } | null =>
  v === 'badge' || v === 'pocket' ? { part: v, slot: CHEST_PARTS[v] } : null;

/**
 * agents.appearance as stored, read tolerantly: null (or anything that is not an object) is no appearance, so the
 * agent is drawn as its own ghost, as before. A slot this build doesn't know, or what is not a part's id, is left
 * off. Whether each part still exists is for the list of parts to say (wornOf), not for this.
 */
export function appearanceFrom(raw: unknown): AgentAppearance | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const stored = (raw as { parts?: unknown }).parts;
  const parts: AgentAppearance['parts'] = {};
  if (typeof stored === 'object' && stored !== null && !Array.isArray(stored)) {
    for (const slot of APPEARANCE_SLOTS) {
      const part = (stored as Record<string, unknown>)[slot];
      if (isPartId(part)) parts[slot] = part;
    }
    const chest = chestPart((stored as Record<string, unknown>).chest);
    if (chest && !parts[chest.slot]) parts[chest.slot] = chest.part;
  }
  return { parts };
}

/** What of an appearance can be drawn and shown: each part that exists, in its own slot. */
export function wornOf(a: AgentAppearance, parts: readonly GhostPart[]): { slot: AppearanceSlot; part: GhostPart }[] {
  return APPEARANCE_SLOTS.flatMap((slot) => {
    const part = parts.find((p) => p.part === a.parts[slot] && p.slot === slot);
    return part ? [{ slot, part }] : [];
  });
}

/** What a dressed ghost wears, in words: «Boina y bufanda», or «Nada encima». */
export function appearanceWords(a: AgentAppearance, parts: readonly GhostPart[]): string {
  const names = wornOf(a, parts).map((w) => w.part.name);
  if (!names.length) return 'Nada encima';
  const words = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}
