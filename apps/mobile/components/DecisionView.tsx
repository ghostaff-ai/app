import { describeError } from '@ghostaff/shared';
import { type ReactNode, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FocusClose } from '@/components/decision/CardFace';
import { FocusCard } from '@/components/decision/FocusCard';
import { FocusTheme } from '@/components/FocusTheme';
import { ErrorText, Loading, Notice } from '@/components/ui';
import { answerLabel } from '@/lib/format';
import { useCanTakeBack } from '@/lib/giveAnswer';
import { success } from '@/lib/haptics';
import { useDecision } from '@/lib/hooks/useDecisions';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { askerOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';
import { useFocusTop } from './decision/useFocusTop';

// One decision on its own screen (app/(app)/decision/[id].tsx: a push, a link, Registro), drawn as
// the deck draws it (empresa-equipo-decision.md, decision 6): in focus, everything in one
// scroll, its answers under it. Words left in the box go with the answer. Once answered it says how, and
// whoever answered can take it back for 30 seconds, until its agent goes on with it.

export function DecisionView({ id, onClose }: { id: string | undefined; onClose: () => void }) {
  const { decision, loading, error, answer, takeBack, streak } = useDecision(id);
  const { active } = useActiveOrg();
  const top = useFocusTop();
  const palette = usePalette();
  const [backError, setBackError] = useState<string | null>(null);
  const undoable = useCanTakeBack(decision, active?.displayName);

  // With no card to draw, the way out is still there: over a chat, nothing else closes this screen.
  const bare = (body: ReactNode) => (
    <FocusTheme palette={palette}>
      <View style={{ paddingTop: top }} className="flex-row px-3">
        <FocusClose onPress={onClose} />
      </View>
      {body}
    </FocusTheme>
  );
  if (loading) return bare(<Loading />);
  // Once read, a later read that fails (offline) leaves the card, with the words in its box.
  if (!decision) {
    return bare(error ? <Notice title="No se ha podido abrir esta decisión" body={error} /> : <Notice title="No encontramos esta decisión" body="Puede que ya esté cerrada." />);
  }

  const agent = askerOf(decision).name;

  // At once (useDecision): refused, the answer comes back with why.
  const undo = async () => {
    setBackError(null);
    try {
      await takeBack();
    } catch (e) {
      setBackError(describeError(e).text);
    }
  };

  const answered = decision.answer ? (
    <View testID="answered" className="mt-4 rounded-[18px] bg-card p-4">
      <Text className="text-base font-semibold text-ink">{answerLabel(decision.answer, agent, decision.options)}</Text>
      {decision.answer.note ? <Text className="mt-2 text-base text-muted">Le dijiste: «{decision.answer.note}»</Text> : null}
      {decision.answer.signedText ? <Text className="mt-2 text-base text-ink">«{decision.answer.signedText}»</Text> : null}
      {undoable ? (
        <Pressable accessibilityRole="button" onPress={() => void undo()} className="mt-3 min-h-11 justify-center self-start" hitSlop={8}>
          <Text className="text-base font-semibold text-ink">Cambiar la respuesta</Text>
        </Pressable>
      ) : null}
      <ErrorText>{backError}</ErrorText>
    </View>
  ) : undefined;

  return (
    <FocusCard
      card={decision}
      streak={streak}
      top={top}
      onClose={onClose}
      answered={answered}
      onAnswer={async (c, words) => {
        await answer({ ...(c.option ? { option: c.option } : { answer: c.answer }), ...words });
        success();
      }}
    />
  );
}
