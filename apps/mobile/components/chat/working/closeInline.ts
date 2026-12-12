// While a reply flows in (agent-working-look.md, decision 3) the words shown so
// far can stop inside a bold, a code span or a link, and Markdown would draw
// its «**» or «[» as they are until the rest arrives. This closes what the
// paragraph being written leaves open, innermost first, drops a marker with
// nothing after it yet, and shows a link still being written as its words.

type Open = { mark: string; at: number };

const PAIRS = ['**', '~~', '*'];

export function closeInline(text: string): string {
  const cut = text.lastIndexOf('\n\n');
  const head = cut < 0 ? '' : text.slice(0, cut + 2);
  let tail = unwrapOpenLink(cut < 0 ? text : text.slice(cut + 2));

  const open: Open[] = [];
  for (let i = 0; i < tail.length; ) {
    const ch = tail[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '`') {
      const end = tail.indexOf('`', i + 1);
      if (end < 0) {
        open.push({ mark: '`', at: i });
        break;
      }
      i = end + 1;
      continue;
    }
    const mark = PAIRS.find((m) => tail.startsWith(m, i));
    if (!mark || isBullet(tail, i, mark)) {
      i += mark?.length ?? 1;
      continue;
    }
    const before = tail[i - 1];
    const after = tail[i + mark.length];
    const top = open.findLastIndex((o) => o.mark === mark);
    if (top >= 0 && before !== undefined && !/\s/.test(before)) open.splice(top, 1);
    else if (after === undefined || !/\s/.test(after)) open.push({ mark, at: i });
    i += mark.length;
  }

  // A marker with nothing after it yet goes; the others close, innermost first.
  while (open.length > 0) {
    const last = open[open.length - 1]!;
    if (tail.slice(last.at + last.mark.length).trim() !== '') break;
    tail = tail.slice(0, last.at) + tail.slice(last.at + last.mark.length);
    open.pop();
  }
  return head + tail + open.map((o) => o.mark).reverse().join('');
}

/** «[words» or «[words](http…» still being written: just its words. */
function unwrapOpenLink(tail: string): string {
  return tail.replace(/\[([^[\]]*)\]\([^)\s]*$/, '$1').replace(/\[([^[\]]*)\]?$/, '$1');
}

/** A list item's «* » at the start of its line, not an emphasis. */
function isBullet(tail: string, i: number, mark: string): boolean {
  if (mark !== '*' || tail[i + 1] !== ' ') return false;
  return tail.slice(tail.lastIndexOf('\n', i - 1) + 1, i).trim() === '';
}
