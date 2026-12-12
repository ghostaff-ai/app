// What of a decision shows when it opens, and what waits below for who scrolls (Álvaro, 2026-12-12): the face
// has hard word limits, and everything else is under the fold. Shared by the guide the agents read
// (record/decisionGuide.ts) and by the app, so a context too long for the face is never on it. Pure, no I/O.

export const FACE_WORDS = { question: 12, context: 40, option: 3, outcome: 15 } as const;

export const decisionWords = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

/** Past the limit by more than a quarter: a word or two over is still short. */
export const overFace = (text: string, max: number): boolean => decisionWords(text) > Math.ceil(max * 1.25);

/** A decision's context on the face, or, when it is too long for it, below with the detail. */
export function faceOf(d: { context: string; detail?: string | null }): { context: string | null; more: string | null } {
  if (!overFace(d.context, FACE_WORDS.context)) return { context: d.context || null, more: d.detail || null };
  return { context: null, more: [d.context, d.detail].filter(Boolean).join('\n\n') };
}
