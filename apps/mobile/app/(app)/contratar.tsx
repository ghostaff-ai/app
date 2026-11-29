import { describeError } from '@ghostaff/shared';
import { agentHello, createAgent } from '@ghostaff/shared/services';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { CloseButton } from '@/components/CloseButton';
import { Button, ErrorText, Notice } from '@/components/ui';
import { letAgentAnswer } from '@/lib/hooks/useChat';
import { useEngine } from '@/lib/hooks/useConnections';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { DEPARTMENT_NAMES, GHOSTS, isGhostId } from '@/lib/team';

// A vacancy, tapped (team-chat.md, decision 8): the ghost, its one-line job and
// «Que empiece». Its name and department come from the job; both change later
// on its page. It joins the team and arrives talking: its first thread opens
// and it introduces itself there, proposing a first piece of work.

export default function Contratar() {
  const { ghost } = useLocalSearchParams<{ ghost: string }>();
  const { active } = useActiveOrg();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const engine = useEngine();

  if (!active || !ghost || !isGhostId(ghost)) return <Notice title="No encontramos este puesto" />;
  if (active.role !== 'owner') return <Notice title="Solo quien es propietario de la empresa incorpora agentes" />;
  const g = GHOSTS[ghost];

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const a = await createAgent(supabase, { orgId: active.id, name: g.label, ghost, department: g.department });
      // It introduces itself in the person's chat with it; without the engine the chat opens quiet.
      const hello = engine ? await agentHello(engine, a.id).catch(() => null) : null;
      if (hello && engine) letAgentAnswer(engine, hello.threadId);
      router.replace(`/chat/${a.id}`);
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 items-center bg-surface px-8 pb-10 pt-8">
      <View className="absolute right-4 top-4">
        <CloseButton />
      </View>
      <Image source={g.picture} style={{ width: 140, height: 140 }} resizeMode="contain" />
      <Text className="mt-3 text-footnote font-medium text-muted">{DEPARTMENT_NAMES[g.department]}</Text>
      <Text accessibilityRole="header" className="mt-1 font-display text-title text-ink">
        {g.label}
      </Text>
      <Text className="mt-2 max-w-[320px] text-center text-[17px] leading-6 text-muted">{g.job}</Text>
      <View className="mt-10 w-full gap-1">
        <Button label="Que empiece" busy={busy} onPress={() => void start()} />
        <Button label="Ahora no" variant="plain" onPress={() => router.back()} />
      </View>
      <ErrorText>{error}</ErrorText>
    </View>
  );
}
