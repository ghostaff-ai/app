import type { AgentRun } from '@ghostaff/shared';
import { Text, View } from 'react-native';
import { saidOf } from '@/components/photo/widget/HeadlinesBody';
import { usePalette } from '@/lib/theme';
import { durationLabel, whenLabel } from '@/lib/widgetWords';

// The agent's runs before the one its «Última ejecución» tells, in the widget opened whole (widget-content.md): every
// one of them, a box each, where a tile shows those that fit.

export function RunsList({ runs, now = new Date() }: { runs: AgentRun[]; now?: Date }) {
  const c = usePalette();
  if (!runs.length) return null;
  return (
    <View testID="widget-detail-runs" className="mt-3 gap-1.5">
      <Text className="px-1 text-caption font-bold uppercase tracking-wide text-muted">Antes</Text>
      {runs.map((run) => {
        const took = durationLabel(run.startedAt, run.finishedAt);
        const when = whenLabel(new Date(run.finishedAt ?? run.startedAt), now);
        return (
          <View key={run.id} testID="widget-detail-run" className="flex-row items-center gap-2.5 rounded-2xl bg-sunk px-3 py-2">
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: run.state === 'failed' ? c.no : c.ok }} />
            <View className="flex-1">
              <Text className="text-caption text-muted">{took ? `${when} · ${took}` : when}</Text>
              <Text className="text-footnote font-semibold text-ink">{saidOf(run)}</Text>
            </View>
            {run.state === 'failed' ? (
              <Text className="text-caption font-bold text-no">falló</Text>
            ) : run.decisionsOpened > 0 ? (
              <Text className="text-caption font-bold" style={{ color: c.waitingText }}>
                {run.decisionsOpened === 1 ? '1 decisión' : `${run.decisionsOpened} decisiones`}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
