import { agentMemoryLink, describeError, MAIN_AGENT_NAME, memoryTitle } from '@ghostaff/shared';
import type { LearnedEntry } from '@ghostaff/shared/services';
import { type Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, Text, View } from 'react-native';
import { Brain, FolderSimple, WarningCircle } from '@/components/icons';
import { Button, ErrorText, Field, ListRow, ListSection, Loading, Notice, RowIcon, ScreenTitle } from '@/components/ui';
import { GrowthBars } from '@/components/growth/GrowthBars';
import { KeyKnowledgeSection } from '@/components/memory/KeyKnowledgeSection';
import { memoryDay, useAskCerebro, useCerebro, useKeyKnowledge } from '@/lib/hooks/useMemory';
import { useGrowth } from '@/lib/hooks/useGrowth';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useTabStackScreenTop } from '@/lib/tabs';
import { usePullRefresh } from '@/lib/hooks/usePullRefresh';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// «Cerebro», in Empresa (agent-memory.md decisions 9–13): Dirección's level and its two bars (GrowthBars), how much the organisation's record holds,
// what the memory learned last (the organisation's notes and every agent's, lessons included), and
// the ways into the saved notes and the whole record. Every member sees it; row-level security
// leaves out the agents a person may not see. «Pregunta» (decision 17) asks the main agent in its
// chat, which answers from the record with the files it comes from, or says it doesn't know. «Lo que aún no sabe»
// (decision 18) is the ring of the key things the main agent picked for the organisation, and what is still missing.

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`;

/** Where a change of the memory opens: the organisation's note, or the agent's. */
const hrefOf = (e: LearnedEntry) => ('agentId' in e.store ? agentMemoryLink(e.store.agentId, e.path) : `/memoria/${e.path}`);

export default function Cerebro() {
  const { active } = useActiveOrg();
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  const { home, loading, error, reload } = useCerebro(active?.id ?? null);
  const pull = usePullRefresh(reload);
  const asking = useAskCerebro(active?.id ?? null);
  const keys = useKeyKnowledge(active?.id ?? null);
  // Apart from the rest: failing to read it costs only its bars.
  const { counts, reload: reloadGrowth } = useGrowth(active?.id ?? null);
  const [question, setQuestion] = useState('');
  const [askError, setAskError] = useState<string | null>(null);
  /** Asks the main agent and opens its chat, where the message is on its way; whether it did. */
  const askIn = async (message: string) => {
    setAskError(null);
    try {
      const agentId = await asking.ask(message);
      if (agentId) router.push(`/chat/${agentId}`);
      return !!agentId;
    } catch (e) {
      setAskError(describeError(e).text);
      return false;
    }
  };
  const send = async () => {
    if (await askIn(question)) setQuestion('');
  };
  /** «Contárselo» and «Pedírsela» on the list of what it should know: the same chat, with their message. */
  const tell = (message: string) => void askIn(message);
  const reloadKeys = keys.reload;

  useFocusEffect(
    useCallback(() => {
      void reload();
      void reloadKeys();
      void reloadGrowth();
    }, [reload, reloadKeys, reloadGrowth]),
  );

  if (loading && !home) return <Loading />;
  if (!home)
    return (
      <Notice
        icon={WarningCircle}
        title="No hemos podido cargar el cerebro"
        body={error ?? undefined}
        action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />}
      />
    );

  const { summary, learned } = home;
  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 40,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl {...pull} />}
    >
      <ScreenTitle subtitle={active ? `Lo que tu equipo sabe de ${active.name}` : undefined}>Cerebro</ScreenTitle>
      {counts ? <GrowthBars name={asking.main?.name ?? MAIN_AGENT_NAME} counts={counts} /> : null}
      <View className="mt-3" testID="cerebro-summary">
        <Text className="font-display text-title2 text-ink">{plural(summary.files, 'archivo', 'archivos')}</Text>
        <Text className="mt-1 text-base text-muted">
          {summary.changedThisWeek === 0 ? 'Nada ha cambiado esta semana' : `${plural(summary.changedThisWeek, 'ha cambiado', 'han cambiado')} esta semana`}
        </Text>
      </View>

      {asking.main ? (
        <View testID="cerebro-ask">
          <Field
            testID="cerebro-question"
            label="Pregúntale"
            hint={`${asking.main.name} te contesta en su chat con los archivos de los que sale, o te dice que no lo sabe.`}
            placeholder="¿Cuánto gastamos en publicidad este mes?"
            value={question}
            onChangeText={setQuestion}
            returnKeyType="send"
            onSubmitEditing={() => void send()}
          />
          <ErrorText>{askError}</ErrorText>
          <View className="mt-3">
            <Button testID="cerebro-ask-send" label="Preguntar" onPress={() => void send()} disabled={!question.trim()} />
          </View>
        </View>
      ) : null}

      <KeyKnowledgeSection
        orgName={active?.name ?? ''}
        knowledge={keys.knowledge}
        loading={keys.loading}
        error={keys.error}
        onRetry={() => void keys.reload()}
        onTell={asking.main ? tell : null}
      />

      <ListSection header="Lo último que ha aprendido">
        {learned.length === 0 ? (
          <ListRow title="Aún no ha aprendido nada" subtitle={`Cuéntale a ${MAIN_AGENT_NAME} lo que quieras que recuerde.`} />
        ) : (
          learned.map((e) => (
            <ListRow
              key={`${'agentId' in e.store ? e.store.agentId : 'org'}:${e.path}`}
              title={memoryTitle(e.path)}
              subtitle={['agentId' in e.store ? e.store.agentName : 'Empresa', memoryDay(e.updatedAt), e.updatedBy].filter(Boolean).join(' · ')}
              chevron
              href={hrefOf(e) as Href}
            />
          ))
        )}
      </ListSection>

      <ListSection>
        <ListRow
          testID="cerebro-notes"
          leading={<RowIcon icon={Brain} />}
          title="Notas de la empresa"
          subtitle={`Lo que ${MAIN_AGENT_NAME} ha guardado`}
          chevron
          href="/cerebro/notas"
        />
        <ListRow
          testID="cerebro-files"
          leading={<RowIcon icon={FolderSimple} />}
          title="Todos los archivos"
          subtitle="Lo que leen los agentes, carpeta a carpeta"
          value={summary.files.toLocaleString('es-ES')}
          chevron
          href="/cerebro/archivos"
        />
      </ListSection>
    </KeyboardScroll>
  );
}
