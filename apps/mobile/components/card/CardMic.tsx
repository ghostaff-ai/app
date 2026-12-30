import { dictateNote } from '@ghostaff/shared/services';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, Platform, Pressable, Text, View } from 'react-native';
import { clock, LiveWave } from '@/components/chat/RecordingBar';
import { CaretLeft, CaretUp, Icon, LockSimple, Microphone, PaperPlaneRight, Trash } from '@/components/icons';
import { Announced } from '@/components/ui';
import { tap } from '@/lib/haptics';
import { holdMove, holdRelease } from '@/lib/hold';
import { useEngine } from '@/lib/hooks/useConnections';
import { claimTouch } from '@/lib/mediaTouch';
import { useVoiceNote } from '@/lib/hooks/useVoiceNote';
import type { Palette } from '@/lib/palette';

// A card's note, spoken (docs/plans/ongoing/card-media.md, Álvaro 2026-12-12): the mic beside the answers works as
// the chat's (lib/hold.ts): hold to record and let go to stop, slide up to lock, slide left to cancel. The words
// come back as text into the card's note box, where the person sees them before answering. A tap opens the box to
// type instead. Nothing of the audio is kept. While it records, its bar takes the box's place (`live`), so nothing
// around it moves (Álvaro, 2026-12-13).

type Mode = 'idle' | 'holding' | 'locked';

/**
 * The mic, and the bar that shows while it records, for the screen to place where its box is, above its buttons.
 * `live` says the bar is recording or turning the words into text: the screen hides the box meanwhile. `onText` gets
 * what was said; `onTap` a tap, to type instead. `open` and `hasWords` say how the box is now.
 */
export function useCardMic({
  orgId,
  onText,
  onTap,
  open,
  hasWords,
  label,
  palette: c,
}: {
  orgId: string;
  onText: (text: string) => void;
  onTap: () => void;
  open: boolean;
  hasWords: boolean;
  /** Who hears it: «Hablar a Orgánico». */
  label: string;
  /** The colours of the card it is on. The hook runs outside the card's own theme, so it can't read them itself. */
  palette: Palette;
}): { mic: ReactNode; bar: ReactNode; live: boolean } {
  const engine = useEngine();
  const [mode, setMode] = useState<Mode>('idle');
  const modeRef = useRef<Mode>('idle');
  const [heard, setHeard] = useState<string | null>(null);
  const slide = useRef(new Animated.Value(0)).current;
  const textRef = useRef(onText);
  textRef.current = onText;
  const tapRef = useRef(onTap);
  tapRef.current = onTap;

  const voice = useVoiceNote({
    send: async (note) => {
      if (!engine) throw new Error('not signed in');
      const text = await dictateNote(engine, orgId, note.audio, note.mimeType);
      if (text) textRef.current(text);
      setHeard(text ? null : 'No se ha oído nada. Prueba otra vez.');
    },
  });

  const setModeBoth = (m: Mode) => {
    modeRef.current = m;
    setMode(m);
  };
  const end = () => {
    slide.setValue(0);
    setModeBoth('idle');
  };
  const begin = (locked: boolean) => {
    setHeard(null);
    setModeBoth(locked ? 'locked' : 'holding');
    tap();
    void voice.start();
  };

  const pressedAt = useRef(0);
  const hold = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          pressedAt.current = Date.now();
          begin(false);
        },
        onPanResponderMove: (_, g) => {
          if (modeRef.current !== 'holding') return;
          slide.setValue(Math.min(0, g.dx));
          const move = holdMove(g.dx, g.dy);
          if (move === 'cancel') {
            void voice.cancel();
            end();
          } else if (move === 'lock') {
            slide.setValue(0);
            setModeBoth('locked');
            tap();
          }
        },
        onPanResponderRelease: () => {
          if (modeRef.current !== 'holding') return;
          if (holdRelease(Date.now() - pressedAt.current) === 'tap') {
            void voice.cancel();
            tapRef.current();
          } else {
            void voice.finish();
          }
          end();
        },
        onPanResponderTerminate: () => {
          if (modeRef.current !== 'holding') return;
          void voice.finish();
          end();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [voice.start, voice.finish, voice.cancel],
  );

  // A note that ended by itself (the 10:00 limit, a call) or never began (no microphone) leaves the bar.
  const active = useRef(false);
  useEffect(() => {
    if (voice.state !== 'idle') active.current = true;
    else if (active.current || voice.error) {
      active.current = false;
      if (modeRef.current !== 'idle') end();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.state, voice.error]);

  const sending = voice.state === 'sending';
  const recording = voice.state === 'recording' || voice.state === 'paused';
  const holding = mode === 'holding';

  const mic = (
    // Its slides cancel and lock: they never swipe the card (mediaTouch.ts).
    <View testID="card-mic-area" onStartShouldSetResponderCapture={claimTouch}>
      <View
        {...hold.panHandlers}
        testID="card-mic"
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Mantén pulsado para hablar; toca para escribir"
        accessibilityState={{ expanded: open, busy: sending }}
        accessibilityActions={[{ name: 'activate' }, { name: 'longpress' }]}
        onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'longpress' ? begin(true) : tapRef.current())}
        // Held, it grows by a scale, which takes no room: nothing around it moves.
        className={`h-[60px] w-[60px] items-center justify-center rounded-full ${holding || open ? 'bg-accent' : 'bg-raised'}`}
        style={[{ transform: [{ scale: holding ? 68 / 60 : 1 }] }, Platform.OS === 'web' ? ({ cursor: 'pointer', userSelect: 'none', touchAction: 'none' } as object) : null]}
      >
        {sending ? (
          <ActivityIndicator color={c.ink} />
        ) : (
          <Icon icon={Microphone} size={24} color={holding || open ? c.onAccent : c.ink} weight={holding ? 'fill' : 'regular'} />
        )}
        {hasWords && !open && !holding ? <View className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full bg-chat-accent" /> : null}
      </View>
    </View>
  );

  const said = voice.error ?? heard;
  const bar =
    mode === 'locked' && (recording || voice.state === 'idle') ? (
      <View testID="card-mic-locked" className="mb-3 h-16 flex-row items-center gap-3 rounded-full bg-card px-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Borrar"
          onPress={() => {
            void voice.cancel();
            end();
          }}
          className="h-12 w-12 items-center justify-center rounded-full active:opacity-60"
        >
          <Icon icon={Trash} size={24} color={c.muted} />
        </Pressable>
        <View className="h-3 w-3 rounded-full bg-no" />
        <Text className="text-lg text-ink" style={{ fontVariant: ['tabular-nums'] }} accessibilityLabel={`Grabando, ${clock(voice.seconds)}`}>
          {clock(voice.seconds)}
        </Text>
        <View className="h-6 flex-1">
          <LiveWave levels={voice.live} colour={c.muted} />
        </View>
        <Pressable
          testID="card-mic-done"
          accessibilityRole="button"
          accessibilityLabel="Terminar y pasar a texto"
          onPress={() => {
            void voice.finish();
            end();
          }}
          className="h-12 w-12 items-center justify-center rounded-full bg-accent active:opacity-80"
        >
          <Icon icon={PaperPlaneRight} size={22} color={c.onAccent} weight="fill" />
        </Pressable>
      </View>
    ) : holding ? (
      <View testID="card-mic-holding" className="mb-3 h-16 flex-row items-center rounded-full bg-card pl-5 pr-4">
        <View className="h-3 w-3 rounded-full bg-no" />
        <Text className="ml-2 text-lg text-ink" style={{ fontVariant: ['tabular-nums'] }}>
          {clock(voice.seconds)}
        </Text>
        <Animated.View className="flex-1 flex-row items-center justify-center" style={{ transform: [{ translateX: slide }] }}>
          <Icon icon={CaretLeft} size={14} color={c.muted} />
          <Text className="ml-1 text-footnote text-muted">Desliza para cancelar</Text>
        </Animated.View>
        {/* Slide up to lock: said in the bar, where it doesn't cover anything. */}
        <View className="flex-row items-center gap-0.5" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Icon icon={LockSimple} size={16} color={c.muted} />
          <Icon icon={CaretUp} size={12} color={c.muted} />
        </View>
      </View>
    ) : sending ? (
      <View testID="card-mic-sending" className="mb-3 h-16 flex-row items-center justify-center gap-2 rounded-full bg-card">
        <ActivityIndicator color={c.muted} />
        <Text className="text-footnote text-muted">Pasando a texto…</Text>
      </View>
    ) : voice.held ? (
      <View testID="card-mic-held" className="mb-2 flex-row items-center justify-center gap-4">
        <Announced className="text-footnote text-no">{said ?? 'No se ha pasado a texto.'}</Announced>
        <Pressable accessibilityRole="button" onPress={() => void voice.resend()} hitSlop={8} className="min-h-11 justify-center active:opacity-60">
          <Text className="text-footnote font-semibold text-ink">Reintentar</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={voice.discard} hitSlop={8} className="min-h-11 justify-center active:opacity-60">
          <Text className="text-footnote font-semibold text-muted">Borrar</Text>
        </Pressable>
      </View>
    ) : said ? (
      <Announced className="mb-2 text-center text-footnote text-no">
        {said}
      </Announced>
    ) : null;

  return { mic, bar, live: mode !== 'idle' || sending };
}
