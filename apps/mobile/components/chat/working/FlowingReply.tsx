import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Markdown } from '@/components/chat/Markdown';
import { useFlowingText } from '@/components/chat/working/useFlowingText';
import { useReducedMotion } from '@/lib/motion';
import { usePalette } from '@/lib/theme';

// An agent's reply as it writes it (agent-working-look.md, decision 3): the
// words flow in with a caret beating at their end. Whether it flows is decided
// when the bubble first shows: a reply working then flows; one already
// finished shows whole. Mount it with the bubble, even before any text, so a
// reply that starts empty still counts as live.

export function FlowingReply({ text, names, working, still }: { text: string; names: string[]; working: boolean; still?: boolean }) {
  const reduced = useReducedMotion();
  const [live] = useState(working);
  const { shown, caret } = useFlowingText(text, { live, working, still: still ?? reduced });
  if (!shown.trim()) return null;
  return <Markdown text={shown} names={names} tail={caret ? <Caret /> : undefined} />;
}

/** A thin bar in the chat's violet, beating at the end of the words. */
function Caret() {
  const c = usePalette();
  const [on, setOn] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setOn((o) => !o), 530);
    return () => clearInterval(t);
  }, []);
  return <Text style={{ color: on ? c.chatAccent : 'transparent' }}>{' ▎'}</Text>;
}
