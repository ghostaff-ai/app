// What the phone's hidden input means to the page. The input reports its whole text after every key, and emptying it
// after each one does not work: React Native drops a `clear()` called from `onChangeText`, as its event count is
// still the previous one. So the input keeps its text and the page gets only the difference: Backspaces for what went
// from the end, then what was added.

export type Keystroke = { kind: 'text'; text: string } | { kind: 'key'; key: 'Backspace' };

const BACKSPACE: Keystroke = { kind: 'key', key: 'Backspace' };

export interface Typing {
  /** The input now holds `text`. */
  changed(text: string): Keystroke[];
  /**
   * The keyboard's Backspace. One that deletes from the input reaches the page through `changed`; on an empty input
   * nothing changes, but the page's field may still hold text, so the key itself goes.
   */
  backspace(): Keystroke[];
}

/** Follows one hidden input, from empty. */
export function typing(): Typing {
  // By whole characters, so an emoji is never split nor deleted twice.
  let held: string[] = [];
  // A Backspace and the change it makes come in either order: iPhone sends the key first, an Android keyboard that
  // is composing a word sends it after. Each tells the other it was counted.
  let keyCame = false;
  let deletionCame = false;

  return {
    changed(text) {
      const next = Array.from(text);
      let same = 0;
      while (same < held.length && same < next.length && held[same] === next[same]) same++;
      const deleted = held.length - same;
      const added = next.slice(same).join('');
      held = next;
      deletionCame = deleted > 0 && !keyCame;
      keyCame = false;
      const strokes: Keystroke[] = Array.from({ length: deleted }, () => BACKSPACE);
      return added ? [...strokes, { kind: 'text', text: added }] : strokes;
    },
    backspace() {
      const counted = deletionCame;
      deletionCame = false;
      if (counted) return [];
      if (held.length === 0) return [BACKSPACE];
      keyCame = true;
      return [];
    },
  };
}
