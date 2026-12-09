import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { DecisionDeck, DeckToast } from '@/components/DecisionDeck';
import { SealCheck, WarningCircle } from '@/components/icons';
import { Button, EmptyState, ErrorText, Loading, Notice, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useDeck } from '@/lib/hooks/useDecisions';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { setTabBarHidden, useTabBarSpace, useTabScreenTop } from '@/lib/tabs';

// Decisiones, the middle tab (empresa-equipo-decision.md, decisions 5–9): what waits for you, one card
// at a time and in focus (components/DecisionDeck.tsx), with the tab bar hidden and a «×» back to
// Equipo. No organisation name here: it is only in Empresa. When nothing waits the tab bar comes back
// with the empty state. What you put aside comes back tomorrow morning, or now if you ask; what was
// decided is in Empresa, Registro, where an answer can still be changed until the agent has it.

export default function Decisiones() {
  // Nothing here scrolls under the bars the system clears: the screen leaves the room itself (lib/tabs.ts).
  const top = useTabScreenTop({ scrolls: false });
  const bottom = useTabBarSpace();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { session } = useAuth();
  const deck = useDeck(active?.id ?? null, session?.user.id ?? null);
  const { reload, clearLast } = deck;
  const count = deck.cards.length;
  const focus = count > 0;

  // Back from a decision's own screen: show what changed there.
  useFocusEffect(useCallback(() => void reload(), [reload]));
  // While a card is in focus the tab bar steps aside; leaving the tab brings it back.
  useFocusEffect(
    useCallback(() => {
      setTabBarHidden(focus);
      return () => setTabBarHidden(false);
    }, [focus]),
  );

  if (deck.loading && count === 0 && !deck.last) return <Loading />;
  if (deck.loadError)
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
        done={deck.done}
        asked={deck.asked}
        onMove={(d, kind, option, words) => void deck.act(d, kind, option, words)}
        toast={toast}
        error={deck.error}
        top={desktop ? 16 : top}
        onClose={() => router.navigate('/')}
      />
    );
  return (
    <View className="flex-1 bg-surface">
      <View
        className="flex-1 px-5"
        style={{ paddingTop: (desktop ? 40 : 12) + top, paddingBottom: 24 + bottom, maxWidth: 480, width: '100%', alignSelf: 'center' }}
      >
        <ScreenTitle>Decisiones</ScreenTitle>
        <ErrorText>{deck.error}</ErrorText>
        <View className="flex-1 justify-center">
          <EmptyState
            icon={SealCheck}
            title="Nada que decidir"
            body={
              deck.asideTotal > 0
                ? `Dejaste ${deck.asideTotal === 1 ? 'una' : deck.asideTotal} para más tarde. Vuelven mañana por la mañana.`
                : 'Cuando un agente necesite tu OK, lo verás aquí.'
            }
            action={
              deck.asideTotal > 0 ? (
                <Button testID="deck-show-aside" label="Verlas ahora" variant="secondary" onPress={() => deck.setShowAside(true)} />
              ) : (
                <Button label="Ver lo decidido" variant="plain" onPress={() => router.push('/empresa/registro')} />
              )
            }
          />
          {toast}
        </View>
      </View>
    </View>
  );
}
