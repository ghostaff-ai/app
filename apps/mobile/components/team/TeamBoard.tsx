import type { Agent } from '@ghostaff/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { CaretRight, Icon, UsersThree, WarningCircle } from '@/components/icons';
import { OpenDrafts } from '@/components/team/OpenDrafts';
import { AgentCard, GeneralCard, HireCard } from '@/components/team/TeamCards';
import { EmptyState, ErrorText, Loading, ScreenTitle } from '@/components/ui';
import { generalChat, teamRows } from '@/lib/chat';
import { useTeam } from '@/lib/hooks/useTeam';
import { useTeamCards } from '@/lib/hooks/useTeamCards';
import { useTrayCount } from '@/lib/hooks/useTrays';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useTabScreenTop } from '@/lib/tabs';
import { cardHeadline, lastWord } from '@/lib/team/card';
import { agentTag, waitingByAgent } from '@/lib/team/status';
import { usePalette } from '@/lib/theme';

// Equipo (empresa-equipo-decision.md, decisions 4 and 5): what waits for you
// on top, General once there are two people, then one wide card per agent (the
// main agent, then whoever is at work, then the rest), and «Contratar» last for
// an owner. The organisation's name is only in Empresa. On a desktop the same
// cards stand in a grid, the Sede: every area's goal at a glance
// (sede-and-trays.md, decision 1).

/** What a banner says waits: the decisions, then the items in the agents' trays («Te esperan 2 decisiones y 40 por revisar»). */
export function waitingWords(decisions: number, items: number): string | null {
  const parts = [
    decisions > 0 ? (decisions === 1 ? '1 decisión' : `${decisions} decisiones`) : null,
    items > 0 ? `${items} por revisar` : null,
  ].filter((p): p is string => p !== null);
  if (!parts.length) return null;
  return `${decisions + items === 1 ? 'Te espera' : 'Te esperan'} ${parts.join(' y ')}`;
}

/** What waits for you, all agents together, decisions and trays' items: a tap opens Decisiones. */
export function WaitingBanner({ decisions, items = 0 }: { decisions: number; items?: number }) {
  const c = usePalette();
  const words = waitingWords(decisions, items);
  if (!words) return null;
  return (
    <Pressable
      testID="team-waiting"
      accessibilityRole="button"
      accessibilityLabel={words}
      onPress={() => router.navigate('/decisiones')}
      className="flex-row items-center rounded-2xl px-4 py-3 active:opacity-80"
      style={{ backgroundColor: `${c.waiting}1A` }}
    >
      <Text className="flex-1 text-base font-semibold" style={{ color: c.waiting }}>
        {words}
      </Text>
      <Icon icon={CaretRight} size={18} color={c.waiting} />
    </Pressable>
  );
}

export function TeamBoard() {
  const top = useTabScreenTop();
  const c = usePalette();
  const desktop = useIsDesktop();
  const team = useTeam({ withStatus: true });
  const { active, agents, threads, members, decisions, working, noAi, owner } = team;
  const cards = useTeamCards(active?.id ?? null);
  const { reload: reloadTeam } = team;
  const { reload: reloadCards } = cards;
  // The items waiting in the agents' trays count in the banner too (sede-and-trays.md).
  const trays = useTrayCount(active?.id ?? null);
  const { reload: reloadTrays } = trays;
  const reload = useCallback(() => {
    reloadTeam();
    void reloadCards();
    void reloadTrays();
  }, [reloadTeam, reloadCards, reloadTrays]);
  useFocusEffect(
    useCallback(() => {
      void reloadCards();
      void reloadTrays();
    }, [reloadCards, reloadTrays]),
  );
  if (!active) return null;
  if (agents.loading && agents.items.length === 0) return <Loading />;

  const rows = teamRows(agents.items, threads, working);
  const general = generalChat(threads, members.length);
  const waiting = waitingByAgent(decisions);
  const tagOf = (a: Agent, unread: boolean) => agentTag({ waiting: waiting[a.id] ?? 0, working: working.has(a.id), unread });
  // Every decision still open, as Decisiones' badge counts them: one with no agent too.
  const waitingTotal = decisions.filter((d) => !d.answer).length;
  // On a desktop, three cards to a row; on a phone, one under another.
  const cell = desktop ? { width: '33.333%' as const, padding: 6 } : undefined;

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

      {waitingTotal + trays.count > 0 ? (
        <View className="mt-4">
          <WaitingBanner decisions={waitingTotal} items={trays.count} />
        </View>
      ) : null}

      <View className={desktop ? 'mt-3 flex-row flex-wrap' : 'mt-4 gap-3'} style={desktop ? { marginHorizontal: -6 } : undefined}>
        {general ? (
          <View style={cell}>
            <GeneralCard thread={general} members={members} />
          </View>
        ) : null}
        {rows.map((r) => (
          <View key={r.agent.id} style={cell}>
            <AgentCard
              agent={r.agent}
              tag={tagOf(r.agent, r.unread)}
              headline={cardHeadline(cards.photos.get(r.agent.id))}
              last={lastWord(r.agent.name, cards.runs.get(r.agent.id), r.last)}
            />
          </View>
        ))}
        {/* The agents left half made: rows, so on a desktop they go under the grid. */}
        {desktop ? null : <OpenDrafts orgId={active.id} owner={owner} />}
        {owner ? (
          <View style={cell}>
            <HireCard />
          </View>
        ) : null}
      </View>
      {desktop ? (
        <View className="mt-3">
          <OpenDrafts orgId={active.id} owner={owner} />
        </View>
      ) : null}
      {cards.failed ? (
        <Text testID="cards-failed" className="mt-3 px-1 text-footnote text-muted">
          No se han podido cargar las cifras ni lo último de cada agente. Desliza hacia abajo para reintentar.
        </Text>
      ) : null}
      <ErrorText>{agents.error}</ErrorText>
    </ScrollView>
  );
}
