import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { Icon, UsersThree, WarningCircle } from '@/components/icons';
import { OpenDrafts } from '@/components/team/OpenDrafts';
import { AgentCard, GeneralCard, HireCard } from '@/components/team/TeamCards';
import { EmptyState, ErrorText, Loading, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { generalChat } from '@/lib/chat';
import { draftKey } from '@/lib/drafts';
import { useDrafts } from '@/lib/hooks/useDrafts';
import { useTeam } from '@/lib/hooks/useTeam';
import { useTeamCards } from '@/lib/hooks/useTeamCards';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useTabScreenTop } from '@/lib/tabs';
import { teamCards } from '@/lib/team/card';
import { usePalette } from '@/lib/theme';

// Equipo (empresa-equipo-decision.md, decisions 5 and 12): General once there are
// two people, then one wide card per agent (whoever is at work, then the latest
// news first, the quiet ones last), and «Contratar» last for an owner. What waits for you is
// each card's tag and Decisiones' badge, never a banner here (sede-and-trays.md,
// decision 1). The organisation's name is only in Empresa. On a desktop the same
// cards stand in a grid, the Sede: every area's goal at a glance
// (sede-and-trays.md, decision 1). A chat with something typed and not sent
// says «Borrador: …» on its card instead of its last line, as WhatsApp does.

export function TeamBoard() {
  const top = useTabScreenTop();
  const c = usePalette();
  const desktop = useIsDesktop();
  const team = useTeam({ withStatus: true });
  const { active, agents, threads, members, decisions, working, noAi, owner } = team;
  const cards = useTeamCards(active?.id ?? null);
  const me = useAuth().session?.user.id;
  // The same keys the chats keep their drafts under (general.tsx, chat/[agent].tsx).
  const keyOf = (chat: string) => (me && active ? draftKey(me, active.id, chat) : '');
  const drafts = useDrafts(me && active ? ['general', ...agents.items.map((a) => `agent:${a.id}`)].map(keyOf) : []);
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

  const rows = teamCards({ agents: agents.items, threads, decisions, working, photos: cards.photos, runs: cards.runs });
  const quiet = cards.loaded && !cards.failed ? 'Nada nuevo esta semana' : null;
  const general = generalChat(threads, members.length);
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

      <View className={desktop ? 'mt-3 flex-row flex-wrap' : 'mt-4 gap-3'} style={desktop ? { marginHorizontal: -6 } : undefined}>
        {general ? (
          <View style={cell}>
            <GeneralCard thread={general} members={members} draft={drafts.get(keyOf('general'))} />
          </View>
        ) : null}
        {rows.map((r) => (
          <View key={r.agent.id} style={cell}>
            <AgentCard card={r} quiet={quiet} draft={drafts.get(keyOf(`agent:${r.agent.id}`))} />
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
          No se han podido cargar las metas ni lo último de cada agente. Desliza hacia abajo para reintentar.
        </Text>
      ) : null}
      <ErrorText>{agents.error}</ErrorText>
    </ScrollView>
  );
}
