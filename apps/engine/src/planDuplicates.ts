// The engine's own check on what an agent proposes to the plan (docs/plans/ongoing/plan-tab-v2.md, B.5): a title
// near-identical to an open task or milestone, or to a proposal still waiting in «Revisar», is not proposed again.
//
// Deterministic and explainable, so a person can tell why one was dropped: both titles become their words (case,
// accents and punctuation folded, the little words that change nothing left out), a word and its plural count as one,
// and two titles are near-identical when the words they share are at least DUPLICATE_THRESHOLD of all their words
// (Jaccard). That catches the same words said another way («Contratar una asesoría legal» / «contratar asesoria
// legal»), not one piece of work in other words («contratar asesoría legal» / «conseguir el documento firmado por el
// abogado»): those rest on the prompts (generalPlan.ts AGREED_SYSTEM, planTools.ts proponer_plan). Pure.

/** The share of words two titles must have in common to be one. 0.8: the same words, or one more among five. */
export const DUPLICATE_THRESHOLD = 0.8;

/** Words that change nothing of what a title asks for. «no» is not one of them. */
const LITTLE_WORDS = new Set(['a', 'al', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'lo', 'los', 'o', 'para', 'por', 'que', 'se', 'su', 'sus', 'u', 'un', 'una', 'unas', 'unos', 'y']);

/** A title's words, once each, in order: lower case, without accents or punctuation, without the little words. */
export function titleWords(title: string): string[] {
  const words = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !LITTLE_WORDS.has(w));
  return [...new Set(words)];
}

/** One word, or its plural: «cliente» and «clientes», «organizador» and «organizadores». */
const sameWord = (a: string, b: string) => a === b || a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`;

/** The words two titles share, of all their words (0 to 1). Two titles with no words to compare share nothing. */
export function titleSimilarity(a: string, b: string): number {
  const left = titleWords(a);
  const right = titleWords(b);
  if (!left.length || !right.length) return 0;
  const unused = [...right];
  let shared = 0;
  for (const w of left) {
    const i = unused.findIndex((r) => sameWord(w, r));
    if (i < 0) continue;
    unused.splice(i, 1);
    shared += 1;
  }
  return shared / (left.length + right.length - shared);
}

export const nearDuplicate = (a: string, b: string) => titleSimilarity(a, b) >= DUPLICATE_THRESHOLD;

/** The first of `among` whose title `title` repeats, if any. */
export function findDuplicate<T extends { title: string }>(title: string, among: readonly T[]): T | undefined {
  return among.find((x) => nearDuplicate(title, x.title));
}
