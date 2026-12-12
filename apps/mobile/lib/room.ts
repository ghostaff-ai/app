/** The height a page floating its footer shows in (KeyboardFloat), and how much of its bottom the footer covers. */
export interface Room {
  height: number;
  footer: number;
}

/** What a button in the page needs of it: the scroll view of the web and the phone's keyboard-aware one both have it. */
export interface Scroller {
  scrollTo(to: { y: number; animated?: boolean }): void;
}
