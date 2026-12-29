import { describeError } from '@ghostaff/shared';
import { getAgentInstructions, isMainAgent } from '@ghostaff/shared/services';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Markdown } from '@/components/chat/Markdown';
import { FileText, WarningCircle } from '@/components/icons';
import { Button, ErrorText, Loading, Notice } from '@/components/ui';
import { useAdjustAgent } from '@/lib/hooks/useAdjustAgent';
import { useAgent } from '@/lib/hooks/useAgents';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// An agent's instructions in full (agent-builder.md, slice 4), for whoever may see it: what it does, what it does
// alone and what it asks. They are changed by talking, never typed here: an owner's button opens the conversation
// with the main agent, which proposes the new text for them to approve.

export default function InstruccionesDelAgente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { agent, team, error: agentError } = useAgent(id, active?.id ?? null);
  // Kept with the agent it was read for, so one agent's text is never shown under another's name.
  const [read, setRead] = useState<{ id: string; text: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const adjust = useAdjustAgent(id ?? null);

  const load = useCallback(() => {
    if (!id) return;
    let current = true;
    setError(null);
    getAgentInstructions(supabase, id)
      .then((text) => current && setRead({ id, text }))
      .catch((e: unknown) => current && setError(describeError(e).text));
    return () => {
      current = false;
    };
  }, [id]);
  // Read again on coming back: they may have been changed in the conversation.
  useFocusEffect(load);

  if (agent === null) return <Notice title="No encontramos este agente" body={agentError ?? undefined} />;
  const text = read && read.id === id ? read.text : undefined;
  if (error && text === undefined) return <Notice icon={WarningCircle} title="No hemos podido abrirlas" body={error} action={<Button label="Reintentar" variant="secondary" onPress={load} />} />;
  if (!agent || text === undefined) return <Loading />;

  const canAdjust = active?.role === 'owner' && active.id === agent.orgId && !agent.isMain && agent.runner !== 'ordago_job';
  const main = team?.find(isMainAgent)?.name ?? 'Dirección';
  const button = canAdjust ? <Button testID="agent-adjust" label={`Ajustar con ${main}`} variant="secondary" busy={adjust.busy} onPress={() => void adjust.open()} /> : null;

  if (!text?.trim()) {
    return (
      <Notice
        icon={FileText}
        title={`${agent.name} aún no tiene instrucciones`}
        body={canAdjust ? `Cuéntale a ${main} cómo quieres que trabaje y te propondrá unas.` : 'Trabaja con lo que dice su línea en el equipo.'}
        action={
          button ? (
            <View>
              {button}
              <ErrorText>{adjust.error}</ErrorText>
            </View>
          ) : undefined
        }
      />
    );
  }
  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: desktop ? 40 : 20, paddingTop: 16, paddingBottom: 48, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center' }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ title: 'Instrucciones' }} />
      <Text className="text-footnote text-muted">Lo que {agent.name} sigue en todo su trabajo.</Text>
      <View testID="agent-instructions-text" className="mt-4">
        <Markdown text={text} names={[]} />
      </View>
      {button ? <View className="mt-8">{button}</View> : null}
      <ErrorText>{adjust.error ?? error}</ErrorText>
    </ScrollView>
  );
}
