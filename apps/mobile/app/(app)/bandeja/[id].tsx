import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { SealCheck } from '@/components/icons';
import { TrayDeck, TrayToast } from '@/components/tray/TrayDeck';
import { useFocusTop } from '@/components/decision/useFocusTop';
import { Button, Loading, Notice } from '@/components/ui';
import { useTrayDeck, useTrays } from '@/lib/hooks/useTrays';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// One tray's items, one at a time (sede-and-trays.md, decision 3), opened from its row in Decisiones.
// The items are read once, when it opens: what is answered here leaves at once, and the list isn't
// read again under the person's thumb.

export default function TrayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const { trays, loading, error } = useTrays(active?.id ?? null);
  // The tray as it was first read: a reload would drop the items answered here, and «Deshacer» needs them.
  const first = useRef<(typeof trays)[number] | null>(null);
  // What was kept of the tray can hold items answered since: it opens with what the read says.
  const found = loading || error ? null : (trays.find((t) => t.id === id) ?? null);
  if (!first.current && found) first.current = found;
  const tray = first.current;
  const deck = useTrayDeck(tray);
  const top = useFocusTop();
  const close = () => (router.canGoBack() ? router.back() : router.navigate('/decisiones'));
  const { clearLast } = deck;
  // The keys answer only while this screen is in front: on the web one pushed over it leaves it mounted.
  const [front, setFront] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFront(true);
      return () => setFront(false);
    }, []),
  );

  if (!tray) {
    if (loading) return <Loading />;
    return error ? (
      <Notice title="No hemos podido abrir la bandeja" body={error} action={<Button label="Volver" variant="secondary" onPress={close} />} />
    ) : (
      <Notice icon={SealCheck} title="Nada en esta bandeja" body="Ya se respondió todo, o el agente la ha vaciado." action={<Button label="Volver" variant="secondary" onPress={close} />} />
    );
  }
  if (!deck.items.length)
    return (
      <Notice
        icon={SealCheck}
        title="Bandeja al día"
        body={deck.error ?? `${tray.agent?.name ?? 'El agente'} verá tus respuestas en su próxima ejecución.`}
        action={
          deck.last ? (
            <Button testID="tray-undo" label="Deshacer la última" variant="secondary" onPress={() => void deck.undo()} />
          ) : (
            <Button label="Volver" variant="secondary" onPress={close} />
          )
        }
      />
    );
  return (
    <TrayDeck
      tray={tray}
      items={deck.items}
      done={deck.done}
      last={deck.last}
      onAnswer={deck.answer}
      onUndo={() => void deck.undo()}
      toast={deck.last ? <TrayToast move={deck.last} onUndo={() => void deck.undo()} onClose={clearLast} /> : null}
      error={deck.error}
      top={top}
      onClose={close}
      keys={front}
    />
  );
}
