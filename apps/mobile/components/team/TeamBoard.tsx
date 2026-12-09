import type { Agent } from '@ghostaff/shared';
import { isMainAgent } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { Icon, UsersThree, WarningCircle } from '@/components/icons';
import { OpenDrafts } from '@/components/team/OpenDrafts';
import { AgentCard, GeneralCard, HireCard } from '@/components/team/TeamCards';
import { EmptyState, ErrorText, Loading, ScreenTitle } from '@/components/ui';
import { generalChat, teamRows } from '@/lib/chat';
import { useTeam } from '@/lib/hooks/useTeam';
import { useTeamCards } from '@/lib/hooks/useTeamCards';
import { DESKTOP_CONTENT_MAX_WIDTH } from '@/lib/layout';
import { useTabScreenTop } from '@/lib/tabs';
import { cardHeadline, lastWord } from '@/lib/team/card';
import { agentTag, waitingByAgent } from '@/lib/team/status';
import { usePalette } from '@/lib/theme';

// Equipo on a phone (empresa-equipo-decision.md, decisions 4 and 5): General
// first once there are two people, then one wide card per agent (the main
// agent, then whoever is at work, then the rest), and «Contratar» last for an
// owner. The organisation's name is only in Empresa. On a desktop Equipo is
// the list beside the open chat instead (TeamList).

export function TeamBoard() {
  const top = useTabScreenTop();
  const c = usePalette();
  const team = useTeam({ withStatus: true });
  const { active, agents, threads, members, decisions, working, noAi, owner } = team;
  const cards = useTeamCards(active?.id ?? null);
  const { reload: reloadTeam } = team;
  const { reload: reloadCards } = cards;
  const reload = useCallback(() => {
    reloadTeam();
    void reloadCards();
  }, [reloadTeam, reloadCards]);
  useFocusEffect(
    useCallback(() => {
      void reloadCards();
    }, [reloadCards]),
  );
  if (!active) return null;
  if (agents.loading && agents.items.length === 0) return <Loading />;

  const rows = teamRows(agents.items, threads, working);
  const general = generalChat(threads, members.length);
  const waiting = waitingByAgent(decisions);
  const tagOf = (a: Agent, unread: boolean) => agentTag({ waiting: waiting[a.id] ?? 0, working: working.has(a.id), unread });

  return (
    <ScrollView
      testID="team-board"
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 96, paddingTop: 12 + top, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center' }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
    >
      <View className="px-1">
        <ScreenTitle>Equipo</ScreenTitle>
      </View>

      {noAi ? (
        <View testID="no-ai" className="mt-4 flex-row items-start rounded-2xl bg-card px-4 py-3.5">
          <View className="mt-0.5">
            <Icon icon={WarningCircle} size={20} color={c.waiting} />
          </View>
          <View className="ml-2.5 flex-1">
            <Text className="text-base font-semibold text-ink">Tu equipo aún no puede trabajar</Text>
            <Text className="mt-1 text-footnote text-muted">
              Falta que quien es propietario de {active.name} conecte una cuenta de IA, en Empresa, Conexiones.
            </Text>
          </View>
        </View>
      ) : null}

      {rows.length === 0 && !owner ? (
        <EmptyState icon={UsersThree} title="Aún no hay nadie en el equipo" body="Quien es propietario de la empresa incorpora a los agentes." />
      ) : null}

      <View className="mt-4 gap-3">
        {general ? <GeneralCard thread={general} members={members} /> : null}
        {rows.map((r) => (
          <AgentCard
            key={r.agent.id}
            agent={r.agent}
            tag={tagOf(r.agent, r.unread)}
            headline={cardHeadline(cards.photos.get(r.agent.id))}
            last={lastWord(r.agent.name, cards.runs.get(r.agent.id), r.last)}
            lead={isMainAgent(r.agent) && (waiting[r.agent.id] ?? 0) > 0}
          />
        ))}
        <OpenDrafts orgId={active.id} owner={owner} />
        {owner ? <HireCard /> : null}
      </View>
      {cards.failed ? (
        <Text testID="cards-failed" className="mt-3 px-1 text-footnote text-muted">
          No se han podido cargar las cifras ni lo último de cada agente. Desliza hacia abajo para reintentar.
        </Text>
      ) : null}
      <ErrorText>{agents.error}</ErrorText>
    </ScrollView>
  );
}
