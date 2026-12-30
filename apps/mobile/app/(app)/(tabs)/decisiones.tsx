import { type Program, type Tray, unheardCount } from '@ghostaff/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView, View } from 'react-native';
import { DecisionDeck, DeckToast } from '@/components/DecisionDeck';
import { SealCheck, WarningCircle } from '@/components/icons';
import { Cover } from '@/components/player/controls';
import { EmptyShapes } from '@/components/Skeleton';
import { SpaceButton } from '@/components/SpacesMenu';
import { Button, EmptyState, ErrorText, ListRow, ListSection, Notice, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { personColour } from '@/lib/chat';
import { asideLine } from '@/lib/deck';
import { useDeck } from '@/lib/hooks/useDecisions';
import { usePrograms } from '@/lib/hooks/usePrograms';
import { useTrays } from '@/lib/hooks/useTrays';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePush } from '@/lib/push/PushProvider';
import { setTabBarHidden, useTabBarSpace, useTabScreenTop } from '@/lib/tabs';
import { lookOf } from '@/lib/team';
import { AgentFace } from '@/components/ghost/AgentFace';

// Decisiones, the middle tab (empresa-equipo-decision.md, decisions 5–9): what waits for you, one card
// at a time and in focus (components/DecisionDeck.tsx), with the tab bar hidden and a «×» back to
// Equipo. The organisation's name is only in Empresa; here, its logo. When no card waits the tab bar comes back
// with the agents' trays (sede-and-trays.md, decision 3: a decision is answered alone, a tray's items in
// a row), one row each, or the empty state when there are none either. What you put aside comes back
// tomorrow morning, or now if you ask; what was decided is in Empresa, Registro, where an answer can
// still be changed for 30 seconds. Below the trays, Escuchar (escuchar.md, decision 1): the
// programmes the agents publish, one row each, drawn as the trays are.

export default function Decisiones() {
  const top = useTabScreenTop();
  const bottom = useTabBarSpace();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { session } = useAuth();
  const deck = useDeck(active?.id ?? null, session?.user.id ?? null);
  const trays = useTrays(active?.id ?? null);
  const programs = usePrograms(active?.id ?? null);
  const { reload, clearLast } = deck;
  const { reload: reloadTrays } = trays;
  const { reload: reloadPrograms } = programs;
  const count = deck.cards.length;
  // On a desktop the sidebar switches the space.
  const space = desktop ? null : <SpaceButton />;
  const focus = count > 0;

  // Back from a decision's or a tray's own screen: show what changed there.
  useFocusEffect(
    useCallback(() => {
      void reload();
      void reloadTrays();
      void reloadPrograms();
    }, [reload, reloadTrays, reloadPrograms]),
  );
  // On view, Decisiones clears the daily push that points at it.
  const { setOnScreen, leaveScreen } = usePush();
  useFocusEffect(
    useCallback(() => {
      setOnScreen('/decisiones');
      return () => leaveScreen('/decisiones');
    }, [setOnScreen, leaveScreen]),
  );
  // While a card is in focus the tab bar steps aside; leaving the tab brings it back.
  useFocusEffect(
    useCallback(() => {
      setTabBarHidden(focus);
      return () => setTabBarHidden(false);
    }, [focus]),
  );

  const lists = trays.trays.length > 0;
  // «Nada que decidir» is said only once the server has answered for the decisions and for the trays since the app
  // opened: an empty list kept from an earlier launch doesn't count, a question may have come meanwhile. From then on
  // it stays while they are read again, and what is new takes its place. «Reintentar» waits again, to show it is at
  // work. The programmes neither hold it nor stand in for it: they show below when they arrive.
  const unanswered = (list: { answeredThisLaunch: boolean; loading: boolean }, error: string | null) => !list.answeredThisLaunch && (list.loading || !error);
  const retrying = deck.loading && !!deck.loadError;
  const waiting = (unanswered(deck, deck.loadError) || unanswered(trays, trays.error) || retrying) && !focus && !lists && !deck.last;
  if (deck.loadError && !waiting)
    return (
      <Notice
        icon={WarningCircle}
        title="No hemos podido cargar las decisiones"
        body={deck.loadError}
        action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />}
      />
    );

  const toast = deck.last ? <DeckToast move={deck.last} onUndo={() => void deck.undo()} onClose={clearLast} /> : null;
  if (focus)
    return (
      <DecisionDeck
        cards={deck.cards}
        asked={deck.asked}
        onMove={(d, kind, option, words) => void deck.act(d, kind, option, words)}
        toast={toast}
        error={deck.error}
        top={desktop ? 16 : top}
        right={space}
        onClose={() => router.navigate('/')}
      />
    );
  const aside =
    deck.later.length ? (
      <Button testID="deck-show-aside" label="Verlas ahora" variant="secondary" onPress={() => deck.setShowAside(true)} />
    ) : null;
  const listen = programs.programs.length ? (
    <ListSection header="Escuchar">
      {programs.programs.map((p) => (
        <ProgramRow key={p.id} program={p} />
      ))}
    </ListSection>
  ) : null;
  return (
    <View className="flex-1 bg-surface">
      <View
        className="flex-1 px-5"
        style={{ paddingTop: (desktop ? 40 : 12) + top, paddingBottom: 24 + bottom, maxWidth: 480, width: '100%', alignSelf: 'center' }}
      >
        <ScreenTitle right={space}>Decisiones</ScreenTitle>
        <ErrorText>
          {deck.error ??
            (trays.error ? `No hemos podido cargar las bandejas: ${trays.error}` : programs.error ? `No hemos podido cargar los programas: ${programs.error}` : null)}
        </ErrorText>
        {waiting ? (
          <View className="flex-1 justify-center">
            <EmptyShapes />
          </View>
        ) : lists ? (
          <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
            <ListSection header="Bandejas">
              {trays.trays.map((t) => (
                <TrayRow key={t.id} tray={t} />
              ))}
            </ListSection>
            {listen}
            {deck.later.length ? (
              <EmptyState icon={SealCheck} title="Ninguna decisión ahora" body={asideLine(deck.later)} action={aside} />
            ) : (
              <View className="mt-6 items-center">
                <Button label="Ver lo decidido" variant="plain" onPress={() => router.push('/empresa/registro', { withAnchor: true })} />
              </View>
            )}
            {toast ? <View className="mt-3">{toast}</View> : null}
          </ScrollView>
        ) : (
          <View className="flex-1 justify-center">
            <EmptyState
              icon={SealCheck}
              title="Nada que decidir"
              body={deck.later.length ? asideLine(deck.later) : 'Cuando un agente necesite tu OK, lo verás aquí.'}
              action={aside ?? <Button label="Ver lo decidido" variant="plain" onPress={() => router.push('/empresa/registro', { withAnchor: true })} />}
            />
            {toast ? <View className="mt-3">{toast}</View> : null}
          </View>
        )}
        {/* With nothing to decide, «Nada que decidir» stays the screen's message, and Escuchar waits below it. */}
        {!lists ? listen : null}
      </View>
    </View>
  );
}

/** A tray with items waiting: its agent's ghost, its title, who keeps it and how many wait. */
function TrayRow({ tray }: { tray: Tray }) {
  const look = lookOf(tray.agent ?? { ghost: 'base' });
  const n = tray.items.length;
  return (
    <ListRow
      testID={`tray-row-${tray.name}`}
      title={tray.title}
      subtitle={tray.agent?.name ?? null}
      leading={<AgentFace ghost={look.ghost} appearance={look.appearance} size={36} />}
      value={String(n)}
      accessibilityLabel={`${tray.title}, de ${tray.agent?.name ?? 'un agente'}: ${n === 1 ? 'uno espera' : `${n} esperan`}`}
      chevron
      href={`/bandeja/${tray.id}`}
    />
  );
}

/** A programme with episodes: its cover, its name, its agent and how many you haven't heard. */
function ProgramRow({ program }: { program: Program }) {
  const n = unheardCount(program);
  return (
    <ListRow
      testID={`program-row-${program.name}`}
      title={program.name}
      subtitle={program.agent?.name ?? null}
      leading={<Cover path={program.cover} colour={personColour(program.agentId)} size={36} />}
      value={n ? String(n) : undefined}
      accessibilityLabel={`${program.name}, de ${program.agent?.name ?? 'un agente'}: ${n === 0 ? 'todo escuchado' : n === 1 ? 'uno sin escuchar' : `${n} sin escuchar`}`}
      chevron
      href={`/programa/${program.id}`}
    />
  );
}
