import type { Agent, Connection } from '@ghostaff/shared';
import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { CaretDown, CaretRight, CaretUp, Check, Icon } from '@/components/icons';
import { Announced, Segmented } from '@/components/ui';
import { monthName } from '@/lib/format';
import { selection } from '@/lib/haptics';
import type { useSpendUsage } from '@/lib/hooks/useConnections';
import { useReducedMotion } from '@/lib/motion';
import { CHART, shades } from '@/lib/palette';
import { type Share, shareLabel, wholePercents } from '@/lib/shares';
import { type Arc, monthsOf, opens, spendAt, type SpendSide, sweep } from '@/lib/spend';
import { useColorVars, usePalette, useScheme } from '@/lib/theme';

// Where the AI goes, on top of Empresa (empresa-sections.md, decision 2): a ring with each agent's part
// of the month, and another with each account's, subscriptions and keys together. Every use counts at
// list price, so the parts compare; only percentages are shown for it, because a subscription isn't paid
// per use. A tap on a part opens it, as a list opens a sub-list: it stays on top, the others go, and the
// ring and the rows under it are what is inside, in shades of its colour, as far as its models (decision
// 5). A tap on it closes it again. A tap on a row's dot takes it out, and the rest is shared out again.
// It shows this month, or another, or all of them added up (decision 6). The ring never moves: it sits at
// the top left at one size, whatever the rows beside it, the state or the month.

const VIEWS = [
  { value: 'agents', label: 'Agentes', testID: 'ai-spend-agents' },
  { value: 'accounts', label: 'Cuentas', testID: 'ai-spend-accounts' },
] as const;

const SIZE = 128;
const R = 51;
const ROUND = 2 * Math.PI * R;
const SWEEP_MS = 320;
/** How far in each opened part pushes what is inside it. */
const INDENT = 10;

/** The last move between rings: into a part, or back out of it. */
interface Move {
  way: 'in' | 'out';
  key: string;
  part: Arc | null;
}

/** All the months added up. */
const ALL = 'all';

export function AiSpend({
  usage,
  agents,
  aiAccounts,
}: {
  usage: ReturnType<typeof useSpendUsage>;
  agents: readonly Pick<Agent, 'id' | 'name'>[];
  aiAccounts: readonly Connection[];
}) {
  const [view, setView] = useState<SpendSide>('agents');
  const [path, setPath] = useState<readonly string[]>([]);
  const [move, setMove] = useState<Move | null>(null);
  // What was taken out of each ring, kept while you go into its parts and back.
  const [outs, setOuts] = useState<Readonly<Record<string, readonly string[]>>>({});
  const [period, setPeriod] = useState<string>(usage.month);
  const [choosing, setChoosing] = useState(false);
  const c = usePalette();
  const scheme = useScheme();
  const month = period === ALL ? null : period;
  const source = { rows: usage.rows, month, thisMonth: usage.month, agents, aiAccounts };
  const { level, shares, opened: keys, unpriced } = spendAt(view, path, source);
  const ringId = (inside: readonly string[]) => JSON.stringify([period, view, ...inside]);
  const outOf = (inside: readonly string[]) => outs[ringId(inside)] ?? [];
  // Each opened part as its own ring showed it: its colour, then shades of it all the way in.
  const opened: Part[] = [];
  const colorsAt = (depth: number, n: number) => (opened[0] && depth > 0 ? shades(opened[0].color, n, scheme) : CHART[scheme]);
  for (const [depth, key] of keys.entries()) {
    const outside = keys.slice(0, depth);
    const around = spendAt(view, outside, source).shares;
    opened.push(partsOf(around, outOf(outside), colorsAt(depth, around.length)).find((p) => p.key === key)!);
  }
  const parts = partsOf(shares, outOf(keys), colorsAt(keys.length, shares.length));
  const go = (next: readonly string[], way: Move['way'], key: string, part: Arc | null) => {
    selection();
    setPath(next);
    setMove({ way, key, part });
  };
  const empty =
    view === 'accounts' && aiAccounts.length === 0
      ? 'Aún no hay ninguna cuenta de IA.'
      : month === null
        ? 'Aún no hay gasto.'
        : month === usage.month
          ? 'Aún no hay gasto este mes.'
          : `No hubo gasto en ${monthName(month)}.`;
  return (
    <View testID="ai-spend" className="mt-4 rounded-3xl bg-card px-4 pb-3.5 pt-4">
      <View className="flex-row items-center justify-between">
        <Segmented
          label="Gasto en IA"
          options={VIEWS}
          value={view}
          onChange={(v) => {
            setView(v);
            setPath([]);
            setMove(null);
          }}
        />
        <Pressable
          testID="ai-spend-period"
          accessibilityRole="button"
          accessibilityLabel={`Periodo: ${periodName(period, usage.month)}`}
          accessibilityHint="Elige otro mes, o todo"
          disabled={!usage.loaded}
          onPress={() => setChoosing(true)}
          hitSlop={8}
          className="min-h-11 flex-row items-center pl-3 active:opacity-60"
        >
          <Text className="mr-1 text-[14px] font-semibold text-ink">{periodName(period, usage.month)}</Text>
          <Icon icon={CaretDown} size={12} color={c.muted} weight="bold" />
        </Pressable>
      </View>
      <PeriodMenu
        open={choosing}
        months={monthsOf(usage.rows, usage.month)}
        thisMonth={usage.month}
        value={period}
        onChoose={(p) => {
          setChoosing(false);
          if (p === period) return;
          selection();
          setPeriod(p);
          setPath([]);
          setMove(null);
        }}
        onClose={() => setChoosing(false)}
      />
      {usage.error ? (
        <Pressable testID="ai-spend-retry" accessibilityRole="button" onPress={() => void usage.reload()} style={{ height: SIZE }} className="mt-3 justify-center px-4 active:opacity-60">
          <Announced className="text-center text-base text-no">No hemos podido leer el gasto.</Announced>
          <Text className="mt-0.5 text-center text-footnote text-muted">Toca para intentarlo otra vez.</Text>
        </Pressable>
      ) : !usage.loaded ? (
        <View style={{ height: SIZE }} className="mt-3 justify-center">
          <Text className="text-center text-base text-muted">Calculando…</Text>
        </View>
      ) : shares.length === 0 ? (
        <View style={{ height: SIZE }} className="mt-3 justify-center">
          <Text className="text-center text-base text-muted">{empty}</Text>
        </View>
      ) : (
        <Ring
          key={ringId(keys)}
          opened={opened}
          parts={parts}
          setOut={(out) => setOuts({ ...outs, [ringId(keys)]: out })}
          move={move}
          canOpen={(p) => opens(level, p)}
          onOpen={(key, part) => go([...keys, key], 'in', key, part)}
          onClose={(depth) => go(keys.slice(0, depth), 'out', keys[depth]!, null)}
        />
      )}
      {usage.loaded && !usage.error && unpriced > 0 ? (
        <Text className="mt-1 text-center text-footnote text-muted">
          {`Sin contar ${unpriced === 1 ? 'un uso de un modelo' : `${unpriced} usos de modelos`} sin precio conocido`}
        </Text>
      ) : null}
    </View>
  );
}

/** «Diciembre», «Noviembre de 2025», «Todo». */
function periodName(period: string, thisMonth: string): string {
  if (period === ALL) return 'Todo';
  const name = monthName(period);
  const word = name.charAt(0).toUpperCase() + name.slice(1);
  return period.slice(0, 4) === thisMonth.slice(0, 4) ? word : `${word} de ${period.slice(0, 4)}`;
}

/** The months with any use, the latest first, and all of them added up: the same card as a chat's menu. */
function PeriodMenu({
  open,
  months,
  thisMonth,
  value,
  onChoose,
  onClose,
}: {
  open: boolean;
  months: readonly string[];
  thisMonth: string;
  value: string;
  onChoose: (period: string) => void;
  onClose: () => void;
}) {
  const c = usePalette();
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={themed} accessibilityLabel="Cerrar" onPress={onClose} className="flex-1 justify-center bg-black/50 px-6">
        <Pressable testID="ai-spend-periods" onPress={() => {}} className="self-center" style={{ width: '100%', maxWidth: 360 }}>
          <View accessibilityRole="radiogroup" accessibilityLabel="Periodo del gasto" className="overflow-hidden rounded-2xl bg-card">
            <Text accessibilityRole="header" className="px-4 pb-1 pt-3 text-footnote font-semibold text-muted">
              Gasto en IA de…
            </Text>
            {[...months, ALL].map((p) => {
              const on = p === value;
              return (
                <Pressable
                  key={p}
                  testID={`ai-spend-period-${p}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => onChoose(p)}
                  className="min-h-12 flex-row items-center justify-between border-t border-line px-4 active:bg-sunk"
                >
                  <Text className={`text-base text-ink ${on ? 'font-semibold' : ''}`}>{periodName(p, thisMonth)}</Text>
                  {on ? <Icon icon={Check} size={18} color={c.accent} weight="bold" /> : null}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** How far the ring is into its move, 0 to 1: 1 at once for whoever asks for less motion. */
function useSweep(moving: boolean): number {
  const reduced = useReducedMotion();
  const [t, setT] = useState(moving && !reduced ? 0 : 1);
  useEffect(() => {
    if (!moving || reduced) {
      setT(1);
      return;
    }
    let frame = 0;
    const start = Date.now();
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / SWEEP_MS);
      setT(1 - (1 - p) ** 3);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [moving, reduced]);
  return t;
}

/** A share as its ring shows it. */
type Part = Share & { color: string; on: boolean; percent: number };

/** A colour belongs to its name: taking one out never repaints the others. */
function partsOf(shares: readonly Share[], out: readonly string[], colors: readonly string[]): Part[] {
  const on = shares.filter((s) => !out.includes(s.key));
  const percents = wholePercents(on.map((s) => s.value));
  return shares.map((s, i) => ({ ...s, color: colors[i % colors.length]!, on: on.includes(s), percent: percents[on.indexOf(s)] ?? 0 }));
}

function Ring({
  opened,
  parts,
  setOut,
  move,
  canOpen,
  onOpen,
  onClose,
}: {
  /** The parts you are inside of, the outermost first. */
  opened: readonly Part[];
  parts: readonly Part[];
  setOut: (out: readonly string[]) => void;
  /** How you got to this ring, which is mounted anew at each step. */
  move: Move | null;
  canOpen: (part: Part) => boolean;
  onOpen: (key: string, part: Arc) => void;
  /** Back to the ring the opened part at this depth is in. */
  onClose: (depth: number) => void;
}) {
  const c = usePalette();
  const [picked, setPicked] = useState<string | null>(move?.way === 'out' ? move.key : null);
  const on = parts.filter((p) => p.on);
  const total = on.reduce((t, p) => t + p.value, 0);
  const marked = on.find((p) => p.key === picked) ?? (opened.length > 0 ? undefined : on[0]);
  const middle = marked ?? opened.at(-1);
  const close = opened.length > 0 ? () => onClose(opened.length - 1) : undefined;
  const gap = on.filter((p) => p.value > 0).length > 1 ? 2.5 : 0;
  let at = 0;
  const arcs = on
    .filter((p) => p.value > 0)
    .map((p) => {
      const from = at;
      at += p.value / total;
      return { ...p, from, to: at };
    });
  const part = move?.way === 'in' ? move.part : (arcs.find((a) => a.key === move?.key) ?? null);
  const t = useSweep(move !== null && part !== null);
  const drawn = arcs.flatMap((a) => {
    const now = part && move && t < 1 ? sweep(a, part, move.way, t) : a;
    return now ? [{ ...a, length: Math.max((now.to - now.from) * ROUND - gap, 1), offset: now.from * ROUND }] : [];
  });
  const open = (key: string) => {
    const arc = arcs.find((a) => a.key === key);
    if (arc) onOpen(key, { from: arc.from, to: arc.to });
  };
  const toggle = ({ key, on: isOn }: Part) => {
    // One always stays.
    if (isOn && on.length === 1) return;
    selection();
    setOut(parts.filter((p) => (p.key === key ? isOn : !p.on)).map((p) => p.key));
    setPicked(isOn || opened.length > 0 ? null : key);
  };
  const tap = (p: Part) => {
    if (!p.on) toggle(p);
    else if (canOpen(p)) open(p.key);
    else if (p.value > 0) setPicked(p.key === picked ? null : p.key);
  };
  return (
    <View className="mt-3 flex-row items-start gap-3">
      <View style={{ width: SIZE, height: SIZE }}>
        <Svg
          width={SIZE}
          height={SIZE}
          accessible
          accessibilityRole="image"
          accessibilityLabel={on.map((p) => `${p.name}, ${shareLabel(p.percent, p.value)}`).join('; ')}
        >
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={c.sunk} strokeWidth={total > 0 && t === 1 ? 0 : 16} />
          <G rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`}>
            {drawn.map((a) => (
              <Circle
                key={a.key}
                testID={`share-arc-${a.key}`}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth={a.key === marked?.key ? 22 : 16}
                strokeDasharray={[a.length, ROUND]}
                strokeDashoffset={-a.offset}
                onPress={() => tap(a)}
              />
            ))}
          </G>
        </Svg>
        {middle ? (
          <View pointerEvents="box-none" className="absolute inset-0 items-center justify-center">
            {/* The opened part's row closes it for a screen reader; here it is only a bigger target. */}
            <Pressable accessible={false} disabled={!close} onPress={close} style={{ width: 76, height: 76 }} className="items-center justify-center rounded-full active:opacity-60">
              <Text testID="share-middle" className="font-display text-title2 text-ink">
                {shareLabel(middle.percent, middle.value)}
              </Text>
              <Text style={{ maxWidth: 62 }} className="text-center text-caption text-muted" numberOfLines={2}>
                {middle.name}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      <View className="flex-1">
        {opened.map((p, depth) => (
          <Pressable
            key={depth}
            testID={`share-close-${depth}`}
            accessibilityRole="button"
            accessibilityState={{ expanded: true }}
            accessibilityLabel={`${p.name}, ${shareLabel(p.percent, p.value)}`}
            accessibilityHint="Lo cierra y vuelve al gráfico de antes"
            onPress={() => onClose(depth)}
            style={{ paddingLeft: depth * INDENT }}
            className="min-h-11 flex-row items-center active:opacity-60"
          >
            <View style={{ backgroundColor: p.color }} className="h-3 w-3 rounded-full" />
            <Text className="ml-2 flex-1 text-[15px] font-semibold leading-[19px] text-ink" numberOfLines={2}>
              {p.name}
            </Text>
            <Text className="ml-1.5 mr-0.5 text-[15px] font-semibold text-ink">{shareLabel(p.percent, p.value)}</Text>
            <Icon icon={CaretUp} size={12} color={c.muted} weight="bold" />
          </Pressable>
        ))}
        {parts.map((p) => {
          const label = p.on ? shareLabel(p.percent, p.value) : null;
          const openable = p.on && canOpen(p);
          return (
            <View key={p.key} testID={`share-row-${p.key}`} style={{ paddingLeft: opened.length * INDENT }} className={`min-h-11 flex-row items-stretch ${p.on ? '' : 'opacity-60'}`}>
              <Pressable
                testID={`share-${p.key}`}
                accessibilityRole="switch"
                accessibilityState={{ checked: p.on }}
                accessibilityLabel={`${p.name} en el gráfico`}
                onPress={() => toggle(p)}
                hitSlop={{ left: 16 }}
                className="w-7 justify-center active:opacity-60"
              >
                <View style={{ borderColor: p.color, backgroundColor: p.on ? p.color : 'transparent' }} className="h-3 w-3 rounded-full border-2" />
              </Pressable>
              <Pressable
                testID={`share-open-${p.key}`}
                accessibilityRole="button"
                accessibilityState={openable ? { expanded: false } : undefined}
                accessibilityLabel={[p.name, label, p.detail].filter(Boolean).join(', ')}
                accessibilityHint={openable ? 'Abre lo que hay dentro' : p.on ? undefined : 'Lo vuelve a poner en el gráfico'}
                disabled={p.on && p.value === 0}
                onPress={() => tap(p)}
                className="-ml-2 flex-1 flex-row items-center active:opacity-60"
              >
                <View className="flex-1">
                  <Text className={`text-[14px] leading-[18px] text-ink ${p.on ? '' : 'line-through'}`} numberOfLines={p.detail ? 1 : 2}>
                    {p.name}
                  </Text>
                  {p.detail ? <Text className="text-caption text-muted">{p.detail}</Text> : null}
                </View>
                {label ? <Text className="ml-1.5 text-[14px] font-semibold text-ink">{label}</Text> : null}
                {openable ? (
                  <View className="ml-0.5">
                    <Icon icon={CaretRight} size={12} color={c.muted} weight="bold" />
                  </View>
                ) : null}
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}
