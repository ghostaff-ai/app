import { isWayKey, type WayInPart, type WayInRow, wayOf } from '@ghostaff/shared';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { Announced } from '@/components/ui';
import { selection } from '@/lib/haptics';

/** What a way-in card can do here: how it was answered, and answering it (the chat screen's). */
export interface WayInControls {
  /** The space's row for that way, once read. */
  row(way: string): WayInRow | undefined;
  /** «Vamos» for a way done elsewhere in the app: answers yes and goes there. */
  go(way: string): Promise<void>;
  answer(way: string, a: 'yes' | 'no' | 'done'): Promise<void>;
}

/**
 * Dirección proposing a way in (direccion-goes-after-you.md): the way, the benefit in its words,
 * «Vamos» and «No, gracias». A way with steps (sharing from any app) opens them here and ends in
 * «Ya está». A no is said back once and the card goes quiet: Dirección never proposes it again.
 */
export function WayInCard({ part, controls, writing = false }: { part: WayInPart; controls?: WayInControls; writing?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (!isWayKey(part.way)) return null;
  const way = wayOf(part.way);
  const answer = controls?.row(part.way)?.answer ?? null;
  const canPress = !!controls && !writing && answer !== 'no' && answer !== 'done';

  const run = async (f: () => Promise<void>) => {
    selection();
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch {
      setError('No se ha podido. Inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  };

  const vamos = () =>
    run(async () => {
      if (way.how === 'steps') {
        setOpen(true);
        await controls!.answer(part.way, 'yes');
      } else {
        await controls!.go(part.way);
      }
    });

  const status = answer === 'no' ? 'Vale. No te lo vuelvo a proponer.' : answer === 'done' ? 'Hecho.' : null;

  return (
    <View testID={`way-in-${part.way}`} className="mt-2 rounded-xl border border-line bg-card p-3" accessibilityLabel={`${way.name}. ${part.benefit}`}>
      <Text className="text-footnote font-semibold text-ink">{way.name}</Text>
      <Text className="mt-1.5 text-caption text-muted">{part.benefit}</Text>
      {open && way.steps ? (
        <View className="mt-2.5 gap-1.5">
          {way.platform === 'ios' && Platform.OS !== 'ios' ? <Text className="text-caption text-muted">En el iPhone:</Text> : null}
          {way.steps.map((s, i) => (
            <Text key={s} className="text-caption text-ink">
              {i + 1}. {s}
            </Text>
          ))}
        </View>
      ) : null}
      {status ? (
        <Text accessibilityLiveRegion="polite" className={`mt-2 text-caption ${answer === 'done' ? 'text-ok' : 'text-muted'}`}>
          {status}
        </Text>
      ) : null}
      {canPress ? (
        <View className="mt-3 flex-row gap-2">
          <Pressable
            testID={open ? 'way-in-done' : 'way-in-go'}
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void (open ? run(() => controls!.answer(part.way, 'done')) : vamos())}
            className="min-h-[44px] flex-1 items-center justify-center rounded-full bg-accent px-3 py-2"
          >
            {busy ? <ActivityIndicator size="small" /> : <Text className="text-footnote font-semibold text-on-accent">{open ? 'Ya está' : 'Vamos'}</Text>}
          </Pressable>
          <Pressable
            testID="way-in-no"
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(() => controls!.answer(part.way, 'no'))}
            className="min-h-[44px] items-center justify-center rounded-full px-4 py-2 active:opacity-60"
          >
            <Text className="text-footnote text-muted">No, gracias</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? (
        <Announced className="mt-2 text-caption text-no">
          {error}
        </Announced>
      ) : null}
    </View>
  );
}
