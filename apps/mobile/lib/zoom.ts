// Where a screen grows out of and shrinks back into (decision-in-chat.md): the card that was tapped, as it
// stood on the window. Kept outside the route, which carries only text.

export type Rect = { x: number; y: number; width: number; height: number };

/** A view that says where it stands on the window. */
type Measurable = { measureInWindow(then: (x: number, y: number, width: number, height: number) => void): void };

let from: Rect | null = null;

/** Remembers where `card` stands, then opens the screen that grows out of it. */
export function zoomFrom(card: Measurable | null, open: () => void) {
  from = null;
  if (!card) return open();
  card.measureInWindow((x, y, width, height) => {
    from = width > 0 && height > 0 ? { x, y, width, height } : null;
    open();
  });
}

/** The card the screen now opening grows out of; null when it opened from anywhere else. */
export const zoomOrigin = (): Rect | null => from;

/** How the whole screen is drawn to stand where the card is: as wide as it, their middles together. */
export function startOf(card: Rect, screen: { width: number; height: number }): { scale: number; dx: number; dy: number } {
  return {
    scale: Math.max(0.2, Math.min(1, card.width / screen.width)),
    dx: card.x + card.width / 2 - screen.width / 2,
    dy: card.y + card.height / 2 - screen.height / 2,
  };
}
