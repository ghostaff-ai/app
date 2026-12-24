import type { PlanTask, PlanTaskSource } from '@ghostaff/shared';
import { Pressable, Text, View } from 'react-native';
import { ErrorText } from '@/components/ui';
import { useTaskEvidence } from '@/lib/hooks/usePlan';
import { openLink } from '@/lib/openLink';
import { taskHistory } from '@/lib/plan';

interface Props {
  orgId: string | null;
  task: PlanTask;
  source: PlanTaskSource;
  /** The name of the agent that has it, if one does. */
  agent: string | null;
  today: string;
}

/**
 * «Historia» of a task that mirrors a plan of the code: what happened to it, a line each; a commit's or a pull
 * request's opens it on GitHub. What the plan itself knows shows at once; the code's lines come when read.
 */
export function TaskHistory({ orgId, task, source, agent, today }: Props) {
  const { evidence, error } = useTaskEvidence(orgId, source);
  const lines = taskHistory(task, agent, evidence, today);
  return (
    <>
      {lines.length ? (
        <View className="mt-5">
          <Text accessibilityRole="header" className="text-footnote font-semibold text-muted">
            Historia
          </Text>
          {lines.map(({ key, text, url }) =>
            url ? (
              <Pressable
                key={key}
                testID={`plan-history-${key}`}
                accessibilityRole="link"
                accessibilityLabel={text}
                accessibilityHint="Abre en GitHub"
                onPress={() => openLink(url)}
                className="min-h-11 justify-center active:opacity-60"
              >
                <Text className="text-footnote text-ink underline">{text}</Text>
              </Pressable>
            ) : (
              <Text key={key} testID={`plan-history-${key}`} accessibilityLabel={text} className="py-1.5 text-footnote text-ink">
                {text}
              </Text>
            ),
          )}
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </>
  );
}
