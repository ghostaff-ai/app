import { type Agent, type Connection, monthSpend } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LimitBar } from '@/components/connections/AiUsage';
import { ListRow, ListSection } from '@/components/ui';
import { aiAccountName, spendByAgent, usdLabel } from '@/lib/connections';
import { monthName } from '@/lib/format';
import type { useMonthAiUsage } from '@/lib/hooks/useConnections';
import { usePalette } from '@/lib/theme';

// «Gasto en IA», on top of Empresa (empresa-equipo-decision.md, decisions 1–3):
// what the AI cost this month, by agent, and each Claude subscription's week.
// The cost is what the keys and Google Cloud used at list price, in dollars,
// so it says «aprox.»; a subscription is not paid per use, so it shows how
// much of its week is gone instead. No cap, no euros. A tap opens Conexiones,
// where each account has its own detail.

export function AiSpend({
  usage,
  agents,
  aiAccounts,
}: {
  usage: ReturnType<typeof useMonthAiUsage>;
  agents: readonly Pick<Agent, 'id' | 'name'>[];
  /** The organisation's AI accounts, in their order. */
  aiAccounts: readonly Connection[];
}) {
  const c = usePalette();
  const spend = monthSpend(usage.rows, usage.month);
  const subscriptions = aiAccounts.filter((a) => a.provider === 'claude');
  const total = spend.costUsd !== null && spend.costUsd > 0 ? spend.costUsd : null;
  const said = usage.error
    ? 'No hemos podido leer el gasto de este mes'
    : !usage.loaded
      ? 'Calculando el gasto de este mes'
      : total !== null
        ? `${usdLabel(total)} aproximadamente este mes`
        : spend.used
          ? 'Este mes todo ha ido con suscripción'
          : 'Aún no hay gasto este mes';
  return (
    <ListSection header={`Gasto en IA · ${monthName(usage.month)}`}>
      <Pressable
        testID="ai-spend"
        accessibilityRole="button"
        accessibilityLabel={said}
        accessibilityHint={usage.error ? 'Vuelve a intentarlo' : 'Abre Conexiones'}
        onPress={usage.error ? () => void usage.reload() : () => router.push('/empresa/conexiones')}
        className="px-4 py-4 active:bg-sunk hover:bg-sunk"
      >
        {usage.error ? (
          <>
            <Text className="text-base text-no">No hemos podido leer el gasto de este mes.</Text>
            <Text className="mt-0.5 text-footnote text-muted">Toca para intentarlo otra vez.</Text>
          </>
        ) : !usage.loaded ? (
          <Text className="text-base text-muted">Calculando…</Text>
        ) : total !== null ? (
          <>
            <View className="flex-row items-baseline">
              <Text testID="ai-spend-total" className="font-display text-title text-ink">
                {usdLabel(total)}
              </Text>
              <Text className="ml-2 text-footnote text-muted">aprox.</Text>
            </View>
            <View className="mt-3 gap-2">
              {spendByAgent(spend.byAgent, agents).map((a) => (
                <View key={a.key} className="flex-row items-baseline justify-between">
                  <Text className="flex-1 text-base text-ink" numberOfLines={1}>
                    {a.name}
                  </Text>
                  <Text className="ml-3 text-base text-muted">{usdLabel(a.costUsd)}</Text>
                </View>
              ))}
            </View>
          </>
        ) : (
          <Text className="text-base text-muted">{spend.used ? 'Este mes todo ha ido con suscripción, sin coste por uso.' : 'Aún no hay gasto este mes.'}</Text>
        )}
      </Pressable>
      {subscriptions.map((s) =>
        s.limits.sevenDay ? (
          <View key={s.id} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}>
            <LimitBar testID={`ai-spend-week-${s.id}`} name={`${aiAccountName(s)} · semana`} window={s.limits.sevenDay} />
          </View>
        ) : (
          <ListRow key={s.id} title={`${aiAccountName(s)} · semana`} value="Sin datos aún" />
        ),
      )}
    </ListSection>
  );
}
