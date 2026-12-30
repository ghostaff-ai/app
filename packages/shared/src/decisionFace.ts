// What of a decision shows when it opens, and what waits below for who scrolls (Álvaro, 2026-12-12): the face
// has hard word limits, and everything else is under the fold. Shared by the guide the agents read
// (record/decisionGuide.ts) and by the app, so a context too long for the face is never on it. Pure, no I/O.

export const FACE_WORDS = { question: 12, context: 20, option: 3, outcome: 15 } as const;

/** The longest context still drawn on the face: the limit was 40 words until 2026-12-30, and those decisions keep theirs. */
export const CONTEXT_SHOWN = 40;

export const decisionWords = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

/** Past the limit by more than a quarter: a word or two over is still short. */
export const overFace = (text: string, max: number): boolean => decisionWords(text) > Math.ceil(max * 1.25);

/** A decision's context on the face, or, when it is too long for it, below with the detail. */
export function faceOf(d: { context: string; detail?: string | null }): { context: string | null; more: string | null } {
  if (!overFace(d.context, CONTEXT_SHOWN)) return { context: d.context || null, more: d.detail || null };
  return { context: null, more: [d.context, d.detail].filter(Boolean).join('\n\n') };
}
