// What an agent's widgets are missing (docs/plans/ongoing/agent-photo.md, «Kept alive»): none, data nobody has
// refreshed, a single one, or so many that nobody reads them. Read from the sync's copy (agent_photos), so it
// holds whatever the agent remembers: the agent hears it in its next run's prompt, and Dirección's weekly
// review reads it of the whole team (teamReview.ts).

import { PHOTO_LIMITS } from '@ghostaff/shared';

/** An agent's widgets as the sync last left them. */
export interface WidgetsNow {
  count: number;
  /** When the agent last said it refreshed them. */
  updatedAt: string;
  /** One it proposed waits for a person: it has done its part. */
  proposing: boolean;
  /** Some have no `aspecto` yet, so they show the app's default look (widget-look.md). */
  unstyled: boolean;
}

/** The columns of `agent_photos` it reads. */
export interface PhotoState {
  drawn_blocks: unknown[] | null;
  drawn_proposal: unknown;
  updated_at: string;
}

/** A file that could not be read, or nothing of it, isn't one with no widgets (unreadFiles.ts says what is wrong). */
export const unreadable = (p: { drawn_blocks: unknown[] | null; skipped: unknown[] | null; error: string | null }) => !p.drawn_blocks?.length && (!!p.error || !!p.skipped?.length);

const hasLook = (b: unknown) => !!b && typeof b === 'object' && 'look' in b;

export const widgetsNow = (p: PhotoState): WidgetsNow => ({
  count: p.drawn_blocks?.length ?? 0,
  updatedAt: p.updated_at,
  proposing: p.drawn_proposal !== null,
  unstyled: (p.drawn_blocks ?? []).some((b) => !hasLook(b)),
});

export type WidgetNeed = 'none_yet' | 'out_of_date' | 'only_one' | 'too_many' | 'unstyled';

/** Widgets not refreshed for this long, by an agent that works, show old numbers. */
export const STALE_DAYS = 7;
/** Near the most an agent may have, a person no longer takes them in. */
export const CROWDED = PHOTO_LIMITS.blocks - 2;

const DAY_MS = 86_400_000;

/** What its widgets need, or null when nothing. `widgets` is null when it keeps no photo at all. */
export function widgetNeed(widgets: WidgetsNow | null, now: Date): WidgetNeed | null {
  if (!widgets || widgets.count === 0) return widgets?.proposing ? null : 'none_yet';
  if (now.getTime() - new Date(widgets.updatedAt).getTime() > STALE_DAYS * DAY_MS) return 'out_of_date';
  if (widgets.count >= CROWDED) return 'too_many';
  if (widgets.count === 1 && !widgets.proposing) return 'only_one';
  return widgets.unstyled ? 'unstyled' : null;
}

const LINES: Record<WidgetNeed, (w: WidgetsNow | null) => string> = {
  none_yet: () => 'Todavía no tienes ningún widget, así que nadie ve cómo va lo tuyo. En esta ejecución, deja una `propuesta` con el primero: la cifra o la lista por la que más te preguntarían. Si tus instrucciones ya te dan los de partida, ponlos directamente en `bloques`.',
  out_of_date: (w) => `Tus widgets enseñan datos del ${w!.updatedAt.slice(0, 10)}. Ponlos al día en esta ejecución, y \`actualizado\` con ellos. Si uno ya no se puede refrescar, dilo en tu último mensaje.`,
  only_one: () => 'Solo tienes un widget. Si hay otro dato tuyo que a alguien le ayude a decidir, déjalo en `propuesta` en esta ejecución; si no lo hay, no propongas por proponer.',
  unstyled: () =>
    'Algunos de tus widgets no tienen `aspecto`, así que salen con el de Ghostaff por defecto. En esta ejecución, dale a cada uno el suyo (tamaño, estilo, color, gráfico y si va fijado) sin tocar sus datos: fija y pon en color solo lo que más importa.',
  too_many: (w) => `Tienes ${w!.count} widgets, demasiados para leerlos de un vistazo. No los cambies por tu cuenta: si en esta ejecución tienes algo que contar, di también cuáles archivarías o juntarías.`,
};

/** What a run's prompt says of its widgets, or null when they need nothing. */
export function widgetLine(widgets: WidgetsNow | null, now: Date): string | null {
  const need = widgetNeed(widgets, now);
  return need && LINES[need](widgets);
}
