import { useEffect, useMemo, useRef, useState } from 'react';

// The words of a reply flow in as the agent writes (agent-working-look.md,
// decision 3). The engine sends the text in bursts (every 400 ms), so the
// bubble lets it in word by word at a reading pace, and speeds up when much
// is waiting, so it never falls far behind. Only a reply that was working when
// its bubble first showed flows: one already finished shows whole, as does
// everything when the phone asks for less motion.

/** One word every this many ms, at a reading pace. */
export const FLOW_WORD_MS = 70;
/** The most a backlog may wait: past it, words come several at a tick. */
const CATCH_UP_MS = 800;

const tokens = (text: string) => text.match(/\S+\s*/g) ?? [];

export function useFlowingText(
  text: string,
  { live, working, still = false }: { live: boolean; working: boolean; still?: boolean },
): { shown: string; caret: boolean } {
  const words = useMemo(() => tokens(text), [text]);
  const flows = live && !still;
  const [count, setCount] = useState(flows ? 0 : words.length);
  // Words a tick: one, or, when a burst arrives, as many as clear what is
  // waiting within CATCH_UP_MS, kept until it is cleared.
  const rate = useRef(1);
  const shownRef = useRef(count);
  shownRef.current = count;
  const total = useRef(count);
  if (words.length !== total.current) {
    total.current = words.length;
    rate.current = Math.max(1, Math.ceil((words.length - shownRef.current) / (CATCH_UP_MS / FLOW_WORD_MS)));
  }

  const behind = flows && count < words.length;
  useEffect(() => {
    if (!behind) return;
    const timer = setInterval(() => setCount((c) => Math.min(total.current, c + rate.current)), FLOW_WORD_MS);
    return () => clearInterval(timer);
  }, [behind]);

  if (!flows) return { shown: text, caret: false };
  const all = count >= words.length;
  return { shown: all ? text : words.slice(0, count).join(''), caret: working || !all };
}
