import { type ChatMuteLength, describeError, markOf, MAX_PINNED_CHATS, pinnedCount } from '@ghostaff/shared';
import { setChatMute, setChatPinned, setChatUnread } from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Icon, UsersThree, WarningCircle } from '@/components/icons';
import { ChatMenu, type ChatMenuAction, type ChatMenuTarget } from '@/components/team/ChatMenu';
import { OpenDrafts } from '@/components/team/OpenDrafts';
import { AgentCard, GeneralCard, HireCard } from '@/components/team/TeamCards';
import { TeamFilterBar, TeamFilterSheet } from '@/components/team/TeamFilters';
import { TeamShapes } from '@/components/Skeleton';
import { SpaceButton } from '@/components/SpacesMenu';
import { EmptyState, ErrorText, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { generalChat } from '@/lib/chat';
import { draftKey } from '@/lib/drafts';
import { useDrafts } from '@/lib/hooks/useDrafts';
import { tap } from '@/lib/haptics';
import { useChatMarks } from '@/lib/hooks/useChatMarks';
import { useTeam } from '@/lib/hooks/useTeam';
import { useTeamCards } from '@/lib/hooks/useTeamCards';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { supabase } from '@/lib/supabase';
import { useTabBarSpace, useTabScreenTop } from '@/lib/tabs';
import { teamCards } from '@/lib/team/card';
import { filterCards, prunedFilter, type TeamFilter, teamFilterFor } from '@/lib/team/filters';
import { useTeamFilter } from '@/lib/hooks/useTeamFilter';
import { count } from '@/lib/usage';
import type { UsageAttrs } from '@ghostaff/shared';
import { usePalette } from '@/lib/theme';

// Equipo (empresa-equipo-decision.md, decisions 5 and 12): General once there are
// two people, then one wide card per agent (whoever is at work, then the latest
// news first, the quiet ones last), and «Contratar» last for an owner. What waits for you is
// each card's tag and Decisiones' badge, never a banner here (sede-and-trays.md,
// decision 1). The organisation's name is only in Empresa; here, its logo. On a desktop the same
// cards stand in a grid, the Sede: every area's goal at a glance
// (sede-and-trays.md, decision 1). A chat with something typed and not sent
// says «Borrador: …» on its card instead of its last line, as WhatsApp does.
// Holding a card opens that chat's menu, as in WhatsApp: «Fijar», «Silenciar»,
// «Marcar como no leído», each the person's own (chat-like-whatsapp.md,
// 2026-12-12); pinned chats go on top. Under General, the filters (agents-under-agents.md, decision 8): by default
// only the person's own agents; a helper is never a card of its own (decision 9).

export function TeamBoard() {
  const top = useTabScreenTop();
  const bottom = useTabBarSpace();
  const c = usePalette();
  const desktop = useIsDesktop();
  const team = useTeam({ withStatus: true });
  const { active, agents, threads, members, decisions, working, noAi, owner } = team;
  const cards = useTeamCards(active?.id ?? null);
  const me = useAuth().session?.user.id;
  // The same keys the chats keep their drafts under (general.tsx, chat/[agent].tsx).
  const keyOf = (chat: string) => (me && active ? draftKey(me, active.id, chat) : '');
  const drafts = useDrafts(me && active ? ['general', ...agents.items.map((a) => `agent:${a.id}`)].map(keyOf) : []);
  const chatMarks = useChatMarks(active?.id ?? null);
  const { reload: reloadTeam, reloadThreads } = team;
  const { reload: reloadCards } = cards;
  const { reload: reloadMarks } = chatMarks;
  const { stored, loaded: filterLoaded, choose } = useTeamFilter(me, active?.id);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState<ChatMenuTarget | null>(null);
  const [menuError, setMenuError] = useState<string | null>(null);
  const reload = useCallback(() => {
    reloadTeam();
    void reloadCards();
    void reloadMarks();
  }, [reloadTeam, reloadCards, reloadMarks]);
  useFocusEffect(
    useCallback(() => {
      void reloadCards();
      void reloadMarks();
    }, [reloadCards, reloadMarks]),
  );
  if (!active) return null;
  // On a desktop, three cards to a row; on a phone, one under another.
  const cell = desktop ? { width: '33.333%' as const, padding: 6 } : undefined;
  const page = { paddingHorizontal: 16, paddingBottom: 24 + bottom, paddingTop: 12 + top, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center' } as const;
  if (agents.loading && agents.items.length === 0)
    return (
      <View className="flex-1 overflow-hidden bg-surface">
        <View style={page}>
          <View className="px-1">
            <ScreenTitle right={desktop ? null : <SpaceButton />}>Equipo</ScreenTitle>
          </View>
          <TeamShapes desktop={desktop} cell={cell} />
        </View>
      </View>
    );

  const marks = chatMarks.marks;
  const all = teamCards({ agents: agents.items, threads, decisions, working, photos: cards.photos, runs: cards.runs, marks });
  const areas = [...new Set(all.map((r) => r.agent.department))];
  // Who left and areas with no agent any more drop out of a saved filter (the members, once read).
  const saved = stored && prunedFilter(stored, me ?? '', members.length ? members.map((m) => m.userId) : null, areas);
  const filter = teamFilterFor(saved, me ?? '', all, agents.items);
  // With one card or none there is nothing to filter, and no row to undo a filter with. Until the saved filter is
  // read, no agent shows: never one list and then another.
  const filtering = !!me && all.length > 1;
  const rows = !filtering ? all : filterLoaded ? filterCards(all, filter, agents.items) : [];
  // Only the chats with a card count toward the pins: a helper's isn't on this screen to unpin.
  const pinnable = all.map((r) => r.agent.id);
  const onFilter = (next: TeamFilter, what: string) => {
    choose(next);
    count(active.id, 'team_filtered', { filter: what as UsageAttrs<'team_filtered'>['filter'] });
  };
  const quiet = cards.loaded && !cards.failed ? 'Nada nuevo esta semana' : null;
  const general = generalChat(threads, members.length);
  const generalMark = markOf(marks, null);
  const generalUnread = !!general && (general.unread || generalMark.unread);
  const openMenu = (target: ChatMenuTarget) => {
    tap();
    setMenuError(null);
    setMenu(target);
  };
  const closeMenu = () => {
    setMenu(null);
    setMenuError(null);
  };
  // The menu closes and the chat's card changes at once; refused, the marks are read again and the menu comes back
  // with why (AGENTS.md, «It feels instant»).
  const onAction = async (a: ChatMenuAction) => {
    if (!menu) return;
    const target = menu;
    const orgId = active.id;
    const agentId = target.agentId;
    if (a.kind === 'pin' && a.pinned && pinnedCount(marks, pinnable) >= MAX_PINNED_CHATS) {
      setMenuError(`Solo puedes fijar ${MAX_PINNED_CHATS} chats.`);
      return;
    }
    if (a.kind === 'pin') chatMarks.change(agentId, { pinnedAt: a.pinned ? new Date().toISOString() : null });
    if (a.kind === 'mute') chatMarks.change(agentId, { muted: a.length === null ? null : mutedUntil(a.length) });
    if (a.kind === 'unread') chatMarks.change(agentId, { unread: a.unread });
    closeMenu();
    try {
      if (a.kind === 'pin' && agentId) await setChatPinned(supabase, { orgId, agentId, pinned: a.pinned });
      if (a.kind === 'mute') await setChatMute(supabase, { orgId, agentId, length: a.length });
      if (a.kind === 'unread') await setChatUnread(supabase, { orgId, agentId, unread: a.unread });
    } catch (e) {
      void reloadMarks();
      setMenu(target);
      setMenuError(describeError(e).text);
      return;
    }
    await reloadMarks();
    // «Marcar como leído» also reads the chat up to now: its newest word stops being unread.
    if (a.kind === 'unread' && !a.unread) reloadThreads();
  };

  return (
    <ScrollView
      testID="team-board"
      className="flex-1 bg-surface"
      contentContainerStyle={page}
      contentInsetAdjustmentBehavior="never"
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
    >
      <View className="px-1">
        <ScreenTitle right={desktop ? null : <SpaceButton />}>Equipo</ScreenTitle>
      </View>

      {noAi ? (
        <View testID="no-ai" className="mt-4 flex-row items-start rounded-2xl bg-card px-4 py-3.5">
          <View className="mt-0.5">
            <Icon icon={WarningCircle} size={20} color={c.waiting} />
          </View>
          <View className="ml-2.5 flex-1">
            <Text className="text-base font-semibold text-ink">Tu equipo aún no puede trabajar</Text>
            <Text className="mt-1 text-footnote text-muted">
              Falta que quien es propietario de {active.name} conecte o active una cuenta de IA, en Empresa, Conexiones.
            </Text>
          </View>
        </View>
      ) : null}

      {all.length === 0 && !owner ? (
        <EmptyState icon={UsersThree} title="Aún no hay nadie en el equipo" body="Quien es propietario de la empresa incorpora a los agentes." />
      ) : null}

      <View className={desktop ? 'mt-3 flex-row flex-wrap' : 'mt-4 gap-3'} style={desktop ? { marginHorizontal: -6 } : undefined}>
        {general ? (
          <View style={cell}>
            <GeneralCard
              thread={general}
              members={members}
              draft={drafts.get(keyOf('general'))}
              unread={generalUnread}
              muted={generalMark.muted !== null}
              onMenu={() => openMenu({ agentId: null, name: 'General', pinned: null, muted: generalMark.muted !== null, unread: generalUnread, hasThread: true })}
            />
          </View>
        ) : null}
        {filtering && filterLoaded ? (
          <View style={desktop ? { width: '100%', padding: 6 } : undefined}>
            <TeamFilterBar filter={filter} me={me} onChange={onFilter} onOpen={() => setSheet(true)} />
          </View>
        ) : null}
        {filtering && filterLoaded && rows.length === 0 ? (
          <View testID="filters-empty" style={desktop ? { width: '100%', padding: 6 } : undefined} className="items-center gap-3 py-8">
            <Text className="text-base font-semibold text-ink">Nadie con estos filtros</Text>
            <Pressable
              testID="filters-clear"
              accessibilityRole="button"
              onPress={() => onFilter({ people: [], states: [], areas: [] }, 'clear')}
              className="min-h-11 justify-center rounded-full bg-accent px-5 active:opacity-80"
            >
              <Text className="text-[15px] font-semibold text-on-accent">Quitar filtros</Text>
            </Pressable>
          </View>
        ) : null}
        {rows.map((r) => (
          <View key={r.agent.id} style={cell}>
            <AgentCard
              card={r}
              quiet={quiet}
              draft={drafts.get(keyOf(`agent:${r.agent.id}`))}
              onMenu={() => openMenu({ agentId: r.agent.id, name: r.agent.name, pinned: r.pinned, muted: r.muted, unread: r.unread, hasThread: r.hasThread })}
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
          No se han podido cargar las metas ni lo último de cada agente. Desliza hacia abajo para reintentar.
        </Text>
      ) : null}
      {chatMarks.failed ? (
        <Text testID="marks-failed" className="mt-3 px-1 text-footnote text-muted">
          No se han podido cargar tus chats fijados ni silenciados. Desliza hacia abajo para reintentar.
        </Text>
      ) : null}
      <ErrorText>{agents.error}</ErrorText>
      {me ? (
        <TeamFilterSheet
          visible={sheet}
          filter={filter}
          me={me}
          members={members}
          areas={areas}
          shown={rows.length}
          onChange={onFilter}
          onClose={() => setSheet(false)}
        />
      ) : null}
      <ChatMenu target={menu} error={menuError} onAction={(a) => void onAction(a)} onClose={closeMenu} />
    </ScrollView>
  );
}

/** Until when a silence of this length holds, as set_chat_muted works it out: on screen before it answers. */
function mutedUntil(length: ChatMuteLength, now = Date.now()): string {
  if (length === 'always') return 'always';
  return new Date(now + (length === 'eight_hours' ? 8 * 3_600_000 : 7 * 86_400_000)).toISOString();
}
