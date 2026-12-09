import { describeError } from '@ghostaff/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { FocusCard } from '@/components/decision/FocusCard';
import { ErrorText, Loading, Notice } from '@/components/ui';
import { answerLabel } from '@/lib/format';
import { success } from '@/lib/haptics';
import { useDecision } from '@/lib/hooks/useDecisions';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { askerOf } from '@/lib/team';
import { useFocusTop } from './decision/useFocusTop';

// One decision on its own screen (app/(app)/decision/[id].tsx: a push, a link, Registro), drawn as
// the deck draws it (empresa-equipo-decision.md, decision 6): in focus, everything open, the round
// buttons floating over it. Words left in the box go with the answer. Once answered it says how, and
// whoever answered can take it back until the sync has handed it to the agent.

export function DecisionView({ id }: { id: string | undefined }) {
  const { decision, loading, error, answer, takeBack, streak } = useDecision(id);
  const { active } = useActiveOrg();
  const top = useFocusTop();
  const [backBusy, setBackBusy] = useState(false);
  const [backError, setBackError] = useState<string | null>(null);

  if (loading) return <Loading />;
  if (error || !decision) return <Notice title="No encontramos esta decisión" body={error ?? 'Puede que ya esté cerrada.'} />;

  const agent = askerOf(decision).name;
  const mine = decision.answer?.byName === active?.displayName;
  const canTakeBack = !!decision.answer && decision.answer.source === 'app' && !decision.answer.writtenBackAt && !decision.closedAt && mine;

  const undo = async () => {
    setBackBusy(true);
    setBackError(null);
    try {
      await takeBack();
    } catch (e) {
      setBackError(describeError(e).text);
    } finally {
      setBackBusy(false);
    }
  };

  const answered = decision.answer ? (
    <View testID="answered" className="mt-6 rounded-[18px] bg-card p-4">
      <Text className="text-base font-semibold text-ink">{answerLabel(decision.answer, agent, decision.options)}</Text>
      {decision.answer.note ? <Text className="mt-2 text-base text-muted">Le dijiste: «{decision.answer.note}»</Text> : null}
      {decision.answer.signedText ? <Text className="mt-2 text-base text-ink">«{decision.answer.signedText}»</Text> : null}
      {canTakeBack ? (
        <Pressable accessibilityRole="button" onPress={backBusy ? undefined : () => void undo()} className="mt-3 min-h-11 justify-center self-start" hitSlop={8}>
          {backBusy ? <ActivityIndicator /> : <Text className="text-base font-semibold text-ink">Cambiar la respuesta</Text>}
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
      onClose={() => (router.canGoBack() ? router.back() : router.navigate('/'))}
      answered={answered}
      onAnswer={async (c, words) => {
        await answer({ ...(c.option ? { option: c.option } : { answer: c.answer }), ...words });
        success();
      }}
    />
  );
}
