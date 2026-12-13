import type { ChatMessage, StepItem } from '@ghostaff/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, Text, View } from 'react-native';
import { CaretRight, Check, Clock, Icon } from '@/components/icons';
import { STEP_ICONS } from '@/components/chat/working/stepIcons';
import { readSteps } from '@/components/chat/working/steps';
import { useReducedMotion } from '@/lib/motion';
import { usePalette } from '@/lib/theme';

// What an agent's reply says it does (agent-working-look.md, decision 2).
// While it works: the step it is on, with its kind's icon and a light running
// across it; a tap opens the list of its steps, each with its icon and what it
// looked at, the current one beating. Once finished: «3 pasos · 9 s», which opens the same list. A reply
// waiting for an AI account to come back (`paused`) says when, whole and still.
// One a person stopped while it was written (`stopped`, stop_reply) says
// «Detenida», quietly, where a finished one gives its steps.
// `still` (the phone asks for less motion) shows the same, without the motion.

const native = Platform.OS !== 'web';
/** The light's width, and how long it takes to cross the line. */
const BAND = 44;
const SWEEP_MS = 1600;

export function WorkingSteps({
  steps,
  state,
  hasText,
  paused = false,
  stopped = false,
  still: stillProp,
}: {
  steps: StepItem[];
  state: ChatMessage['state'];
  hasText: boolean;
  /** Waiting for an AI account to come back: its one step says until when. */
  paused?: boolean;
  /** Someone stopped it while it was written: what it had written stays. */
  stopped?: boolean;
  /** No motion; by default, when the phone asks for less. */
  still?: boolean;
}) {
  const c = usePalette();
  const reduced = useReducedMotion();
  const still = stillProp ?? reduced;
  const [open, setOpen] = useState(false);
  if (state === 'failed') return <Text className="mb-1 text-footnote text-no">No ha podido terminar</Text>;
  if (stopped && state !== 'working') {
    return (
      <Text testID="reply-stopped" className="mb-1 text-footnote text-muted">
        Detenida
      </Text>
    );
  }
  if (paused && state === 'working') {
    return (
      <View className="mb-1 flex-row items-start">
        <View className="mt-0.5">
          <Icon icon={Clock} size={14} color={c.muted} weight="bold" />
        </View>
        <Text className="ml-1.5 flex-1 text-footnote text-muted">{steps.map((s) => s.text).join('. ')}</Text>
      </View>
    );
  }
  const { now, done, took } = readSteps(steps, state, hasText);
  if (!now && done.length === 0) return null;

  const summary = now?.text ?? (done.length > 1 ? `${done.length} pasos${took ? ` · ${took}` : ''}` : `Hecho${took ? ` · ${took}` : ''}`);
  const action = open ? 'Ocultar' : 'Ver';
  const what = now ? 'lo que está haciendo' : 'lo que ha hecho';

  return (
    <View className="mb-1" accessibilityLiveRegion={now ? 'polite' : undefined}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${summary}. ${action} ${what}`}
        onPress={() => setOpen((o) => !o)}
        hitSlop={8}
        className="min-h-7 flex-row items-center self-start active:opacity-60"
      >
        {now ? (
          <>
            <View className="shrink-0">
              <Icon icon={STEP_ICONS[now.kind]} size={15} color={c.chatAccent} weight="bold" />
            </View>
            <Shimmer text={now.text} still={still} />
          </>
        ) : (
          <>
            <Icon icon={Check} size={13} color={c.ok} weight="bold" />
            <Text className="ml-1.5 text-caption text-muted">{summary}</Text>
          </>
        )}
        <View className="shrink-0" style={{ marginLeft: 6, transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
          <Icon icon={CaretRight} size={11} color={c.muted} weight="bold" />
        </View>
      </Pressable>

      {open ? (
        <View className="mt-1.5 gap-2 rounded-xl bg-surface p-2.5">
          {done.map((step, i) => (
            <StepRow key={`${i}-${step.text}`} step={step} label="Hecho" colour={c.muted} />
          ))}
          {now ? <StepRow step={now} label="Ahora" colour={c.chatAccent} beat={!still} current /> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The step in muted text with a band of the chat's violet crossing it: the
 * same text again, on top, seen only through a window that slides along. Two
 * transforms, so it runs on the native driver, and no masking module. A long
 * step wraps whole (the light crosses every line), never cut short.
 */
function Shimmer({ text, still }: { text: string; still: boolean }) {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(-BAND)).current;
  useEffect(() => {
    if (still || width === 0) return;
    x.setValue(-BAND);
    const loop = Animated.loop(
      Animated.timing(x, { toValue: width, duration: SWEEP_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
    );
    loop.start();
    return () => loop.stop();
  }, [still, width, x]);
  const label = 'text-footnote font-semibold';
  return (
    <View className="ml-1.5 flex-shrink" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Text className={`${label} text-muted`}>{text}</Text>
      {still ? null : (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: BAND, overflow: 'hidden', transform: [{ translateX: x }] }}
        >
          <Animated.View style={{ width, transform: [{ translateX: Animated.multiply(x, -1) }] }}>
            <Text className={`${label} text-chat-accent`}>{text}</Text>
          </Animated.View>
        </Animated.View>
      )}
    </View>
  );
}

/** One step in the open list: its kind's icon, its line and, below, what it looked at. */
function StepRow({ step, label, colour, beat = false, current = false }: { step: StepItem; label: string; colour: string; beat?: boolean; current?: boolean }) {
  return (
    <View accessibilityLabel={`${label}: ${step.text}${step.detail ? `, ${step.detail}` : ''}`} className="flex-row items-start">
      <View className="mt-0.5 h-4 w-4 items-center justify-center">
        <Beat on={beat}>
          <Icon icon={STEP_ICONS[step.kind]} size={14} color={colour} weight={current ? 'bold' : 'regular'} />
        </Beat>
      </View>
      <View className="ml-2 flex-1">
        <Text className={`text-footnote ${current ? 'font-semibold text-ink' : 'text-muted'}`}>{step.text}</Text>
        {step.detail ? (
          <Text className="text-caption text-muted" numberOfLines={2}>
            {step.detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** The current step's icon, beating. */
function Beat({ on, children }: { on: boolean; children: ReactNode }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!on) {
      v.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 0.35, duration: 600, useNativeDriver: native }),
        Animated.timing(v, { toValue: 1, duration: 600, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [on, v]);
  return <Animated.View style={{ opacity: v }}>{children}</Animated.View>;
}
