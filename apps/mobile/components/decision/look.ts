import { type AsksFor, type Decision, RULE_KIND, type Tray } from '@ghostaff/shared';
import { ArrowsSplit, Coins, Eye, HandPalm, type IconComponent, ShieldWarning, Signature, Tray as TrayIcon } from '@/components/icons';
import { cardPalette, type Palette, useScheme, type WidgetHue } from '@/lib/theme';

// The look of a card, by what it asks of the person (decision-card-colours.md; Jaime, 2026-12-30): a colour, an icon and
// a few words at the top, so it is known before the question is read. What the card is comes first (a rule, a choice
// that is costly to undo, something only a person can do), since it also changes how it is answered; then what the agent
// said it asks for; and with neither, options are a course to choose and a yes or no is an approval.

export interface CardLook {
  label: string;
  hue: WidgetHue;
  icon: IconComponent;
}

const ASKS: Record<AsksFor, CardLook> = {
  course: { label: 'Elegir rumbo', hue: 'blue', icon: ArrowsSplit },
  approval: { label: 'Dar el visto bueno', hue: 'pink', icon: Eye },
  money: { label: 'Dinero', hue: 'teal', icon: Coins },
};
const RULE: CardLook = { label: 'Firmar una regla', hue: 'sky', icon: Signature };
const CARE: CardLook = { label: 'Con cuidado', hue: 'ink', icon: ShieldWarning };
const YOURS: CardLook = { label: 'Te toca a ti', hue: 'violet', icon: HandPalm };

export function cardLook(d: Pick<Decision, 'kind' | 'highStakes' | 'toDo' | 'asksFor' | 'options'>): CardLook {
  if (d.kind === RULE_KIND) return RULE;
  if (d.highStakes) return CARE;
  if (d.toDo) return YOURS;
  return ASKS[d.asksFor ?? (d.options.length ? 'course' : 'approval')];
}

/** A tray's: each of its items is a yes or a no, as an approval is, so it wears that colour, and its own name. */
export const trayLook = (t: Pick<Tray, 'title'>): CardLook => ({ label: t.title, hue: ASKS.approval.hue, icon: TrayIcon });

/** The palette a card is drawn in, by day or after dark as the phone says. */
export function useCardPalette(): (d: Parameters<typeof cardLook>[0]) => Palette {
  const scheme = useScheme();
  return (d) => cardPalette(scheme, cardLook(d).hue);
}
