import { type Agent, type Connection, monthUse } from '@ghostaff/shared';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { Segmented } from '@/components/ui';
import { accountShares, agentShares } from '@/lib/connections';
import { monthName } from '@/lib/format';
import { selection } from '@/lib/haptics';
import type { useMonthAiUsage } from '@/lib/hooks/useConnections';
import { foldShares, type Share, shareLabel, wholePercents } from '@/lib/shares';
import { CHART, usePalette, useScheme } from '@/lib/theme';

// Where the AI goes, on top of Empresa (empresa-sections.md, decision 2): a ring with each agent's part
// of the month, and another with each account's, subscriptions and keys together. Every use counts at
// list price, so the parts compare; only percentages are shown for it, because a subscription isn't paid
// per use. A tap on a name takes it out and the rest is shared out again; a tap on a part puts it in the middle.

type Side = 'agents' | 'accounts';
const VIEWS = [
  { value: 'agents', label: 'Agentes', testID: 'ai-spend-agents' },
  { value: 'accounts', label: 'Cuentas', testID: 'ai-spend-accounts' },
] as const;

const SIZE = 128;
const R = 51;
const ROUND = 2 * Math.PI * R;

export function AiSpend({
  usage,
  agents,
  aiAccounts,
}: {
  usage: ReturnType<typeof useMonthAiUsage>;
  agents: readonly Pick<Agent, 'id' | 'name'>[];
  aiAccounts: readonly Connection[];
}) {
  const [view, setView] = useState<Side>('agents');
  const use = monthUse(usage.rows, usage.month);
  const month = monthName(usage.month);
  const shares = foldShares(view === 'agents' ? agentShares(use.byAgent, agents) : accountShares(use.byAccount, aiAccounts));
  return (
    <View testID="ai-spend" className="mt-4 rounded-3xl bg-card px-4 pb-3.5 pt-4">
      <View className="flex-row justify-center">
        <Segmented label="Gasto en IA" options={VIEWS} value={view} onChange={setView} />
      </View>
      {usage.error ? (
        <Pressable testID="ai-spend-retry" accessibilityRole="button" onPress={() => void usage.reload()} className="min-h-[180px] justify-center px-4 active:opacity-60">
          <Text className="text-center text-base text-no">No hemos podido leer el gasto de este mes.</Text>
          <Text className="mt-0.5 text-center text-footnote text-muted">Toca para intentarlo otra vez.</Text>
        </Pressable>
      ) : !usage.loaded ? (
        <View className="min-h-[180px] justify-center">
          <Text className="text-center text-base text-muted">Calculando…</Text>
        </View>
      ) : shares.length === 0 ? (
        <View className="min-h-[180px] justify-center">
          <Text className="text-center text-base text-muted">{view === 'agents' ? 'Aún no hay gasto este mes.' : 'Aún no hay ninguna cuenta de IA.'}</Text>
        </View>
      ) : (
        // Each view keeps its own choices, and starts again in another organisation's numbers.
        <Ring key={view} shares={shares} />
      )}
      {usage.loaded && !usage.error ? (
        <Text className="mt-1 text-center text-footnote text-muted">
          {view === 'agents' ? `Reparto del gasto en ${month}` : `De dónde sale el gasto en ${month}`}
          {use.unpriced > 0 ? `. Sin contar ${use.unpriced === 1 ? 'un uso de un modelo' : `${use.unpriced} usos de modelos`} sin precio conocido` : ''}
        </Text>
      ) : null}
    </View>
  );
}

function Ring({ shares }: { shares: readonly Share[] }) {
  const c = usePalette();
  const colors = CHART[useScheme()];
  const [out, setOut] = useState<readonly string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  // A colour belongs to its name: taking one out never repaints the others.
  const all = shares.map((s, i) => ({ ...s, color: colors[i % colors.length]!, on: !out.includes(s.key) }));
  const on = all.filter((s) => s.on);
  const percents = wholePercents(on.map((s) => s.value));
  const total = on.reduce((t, s) => t + s.value, 0);
  const percentOf = (key: string) => percents[on.findIndex((s) => s.key === key)] ?? 0;
  const middle = on.find((s) => s.key === picked) ?? on[0];
  const gap = on.filter((s) => s.value > 0).length > 1 ? 2.5 : 0;
  let at = 0;
  const arcs = on
    .filter((s) => s.value > 0)
    .map((s) => {
      const length = (s.value / total) * ROUND;
      const arc = { ...s, length: Math.max(length - gap, 1), at };
      at += length;
      return arc;
    });
  const toggle = (key: string, isOn: boolean) => {
    // One always stays.
    if (isOn && on.length === 1) return;
    selection();
    setOut(isOn ? [...out, key] : out.filter((k) => k !== key));
    setPicked(isOn ? null : key);
  };
  return (
    <View className="mt-3 flex-row items-center gap-3">
      <View style={{ width: SIZE, height: SIZE }}>
        <Svg
          width={SIZE}
          height={SIZE}
          accessible
          accessibilityRole="image"
          accessibilityLabel={on.map((s) => `${s.name}, ${shareLabel(percentOf(s.key), s.value)}`).join('; ')}
        >
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={c.sunk} strokeWidth={total > 0 ? 0 : 16} />
          <G rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`}>
            {arcs.map((a) => (
              <Circle
                key={a.key}
                testID={`share-arc-${a.key}`}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth={a.key === middle?.key ? 22 : 16}
                strokeDasharray={[a.length, ROUND]}
                strokeDashoffset={-a.at}
                onPress={() => setPicked(a.key)}
              />
            ))}
          </G>
        </Svg>
        {middle ? (
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <Text testID="share-middle" className="font-display text-title2 text-ink">
              {shareLabel(percentOf(middle.key), middle.value)}
            </Text>
            <Text style={{ maxWidth: 62 }} className="text-center text-caption text-muted" numberOfLines={2}>
              {middle.name}
            </Text>
          </View>
        ) : null}
      </View>
      <View className="flex-1">
        {all.map((s) => (
          <Pressable
            key={s.key}
            testID={`share-${s.key}`}
            accessibilityRole="switch"
            accessibilityState={{ checked: s.on }}
            accessibilityLabel={[s.name, s.on ? shareLabel(percentOf(s.key), s.value) : null, s.detail].filter(Boolean).join(', ')}
            accessibilityHint={s.on ? 'Lo quita del gráfico' : 'Lo vuelve a poner en el gráfico'}
            onPress={() => toggle(s.key, s.on)}
            className={`min-h-11 flex-row items-center active:opacity-60 ${s.on ? '' : 'opacity-60'}`}
          >
            <View style={{ borderColor: s.color, backgroundColor: s.on ? s.color : 'transparent' }} className="h-2.5 w-2.5 rounded-full border-2" />
            <View className="ml-2 flex-1">
              <Text className={`text-[14px] leading-[18px] text-ink ${s.on ? '' : 'line-through'}`} numberOfLines={s.detail ? 1 : 2}>
                {s.name}
              </Text>
              {s.detail ? <Text className="text-caption text-muted">{s.detail}</Text> : null}
            </View>
            {s.on ? <Text className="ml-1.5 text-[14px] font-semibold text-ink">{shareLabel(percentOf(s.key), s.value)}</Text> : null}
          </Pressable>
        ))}
      </View>
    </View>
  );
}
