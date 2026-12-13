// What an agent's reply says it does, one step at a time
// (docs/plans/ongoing/agent-working-look.md, PR 2). The engine writes each step
// with its kind (for the app's icon) and, where the call says it, what it looked
// at. The kinds live here, in one place for the engine and the app.
//
// `messages.step_items` holds these; `messages.steps` keeps their words only,
// for app builds from before, which draw each step as text.

export const STEP_KINDS = [
  'conversation',
  'mail',
  'calendar',
  'memory',
  'files',
  'web',
  'social',
  'money',
  'people',
  'tasks',
  'team',
  'decision',
  'drawing',
  'settings',
  'writing',
  'paused',
  'done',
  'took',
  'other',
] as const;

export type StepKind = (typeof STEP_KINDS)[number];

export interface StepItem {
  /** The line a person reads: «Buscando en el correo». */
  text: string;
  kind: StepKind;
  /** What it looked at, when the call says it: «facturas de la gestoría». */
  detail?: string;
}

/** A detail is a glance, never a dump of the call. */
export const STEP_DETAIL_MAX = 80;

/** The writing step, last while the words come. */
export const WRITING_STEP: StepItem = { text: 'Escribiendo', kind: 'writing' };

/** How long a reply took, its last step once done («9 s»). */
export function tookStep(seconds: number): StepItem {
  return { text: `${seconds} s`, kind: 'took' };
}

const KINDS = new Set<string>(STEP_KINDS);

/**
 * `messages.step_items` as stored, read tolerantly: null when absent or not a
 * list; an item without words is left out, an unknown kind reads as «other».
 */
export function parseStepItems(raw: unknown): StepItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: StepItem[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const { text, kind, detail } = r as Record<string, unknown>;
    if (typeof text !== 'string' || !text.trim()) continue;
    items.push({
      text,
      kind: typeof kind === 'string' && KINDS.has(kind) ? (kind as StepKind) : 'other',
      ...(typeof detail === 'string' && detail.trim() ? { detail: Array.from(detail).slice(0, STEP_DETAIL_MAX).join('') } : {}),
    });
  }
  return items;
}

/** A step written as words only (a message from before step_items): its kind as far as the words say. */
export function legacyStep(text: string): StepItem {
  if (/^\d+ s$/.test(text)) return { text, kind: 'took' };
  if (text === 'Hecho') return { text, kind: 'done' };
  if (text === WRITING_STEP.text) return { text, kind: 'writing' };
  if (text === 'Leyendo la conversación') return { text, kind: 'conversation' };
  return { text, kind: 'other' };
}

/** A message's steps, from step_items when it has them, else from its words. */
export function stepsOf(m: { steps: string[]; stepItems?: StepItem[] | null }): StepItem[] {
  return m.stepItems ?? m.steps.map(legacyStep);
}

/**
 * What a tool call looked at, from its input: the first short text among the
 * fields tools name it by (a search's query, a file's path, a link's site, an
 * event's title). A link says only its site: its path or query may carry a
 * token, and the step is stored before the call is allowed. Undefined when
 * none says it.
 */
export function stepDetail(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const fields = input as Record<string, unknown>;
  for (const key of DETAIL_FIELDS) {
    const v = fields[key];
    if (typeof v !== 'string') continue;
    const one = key === 'url' ? siteOf(v) : v.replace(/\s+/g, ' ').trim();
    if (!one) continue;
    // By characters, never UTF-16 units: half an emoji is JSON the database refuses.
    const chars = Array.from(one);
    return chars.length > STEP_DETAIL_MAX ? `${chars.slice(0, STEP_DETAIL_MAX - 1).join('')}…` : one;
  }
  return undefined;
}

const DETAIL_FIELDS = ['query', 'q', 'search', 'path', 'file', 'url', 'title', 'subject', 'name'];

/** A link's site («app.ejemplo.com»), or '' when it isn't one. */
function siteOf(url: string): string {
  try {
    return new URL(url.trim()).hostname;
  } catch {
    return '';
  }
}
