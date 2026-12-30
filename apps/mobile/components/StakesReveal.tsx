import { Text, View } from 'react-native';
import { AnswerButton } from '@/components/decision/AnswerButton';
import type { Choice } from '@/lib/deck';

// A high-stakes decision hides the agent's pick until the person has chosen
// (docs/decisions/decision-model.md, decision 3): your pick first, then the
// agent's, then keep yours or switch. Only shown when the two differ.

export function StakesReveal({
  chosen,
  pick,
  agent,
  busy,
  onKeep,
  onSwitch,
}: {
  chosen: Choice;
  pick: Choice;
  agent: string;
  busy?: boolean;
  onKeep: () => void;
  onSwitch: () => void;
}) {
  return (
    <View testID="stakes-reveal" accessibilityLiveRegion="polite">
      <Text className="text-center text-[15px] leading-[22px] text-ink">
        Elegiste <Text className="font-semibold">{chosen.label}</Text>. {agent} recomendaba{' '}
        <Text className="font-semibold">{pick.label}</Text>.
      </Text>
      <View className="mt-3 gap-[9px]">
        <AnswerButton testID="stakes-keep" answer={{ key: 'keep', label: `Quedarme con «${chosen.label}»`, if: chosen.if, primary: true }} busy={!!busy} disabled={!!busy} onPress={onKeep} />
        <AnswerButton testID="stakes-switch" answer={{ key: 'switch', label: `Cambiar a «${pick.label}»`, if: pick.if, primary: false }} busy={false} disabled={!!busy} onPress={onSwitch} />
      </View>
    </View>
  );
}
