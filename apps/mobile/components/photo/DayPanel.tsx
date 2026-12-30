import { arrangeWidgets, type Widget, type WidgetSettings } from '@ghostaff/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { CaretLeft, CaretRight, Icon } from '@/components/icons';
import { WidgetDetail } from '@/components/photo/widget/WidgetDetail';
import { WidgetGrid } from '@/components/photo/widget/WidgetGrid';
import { Button } from '@/components/ui';
import { shortTime } from '@/lib/chat';
import { shiftDay, todayIso, weekOf } from '@/lib/format';
import { selection } from '@/lib/haptics';
import { usePhotoDays } from '@/lib/hooks/usePhotoDays';
import { useWhenChatMoves } from '@/lib/hooks/useWhenChatMoves';

// An agent's panel of each day (agent-photo.md, «Days»), over its widgets: the week to pick a day from, arrows to the
// one before and after, and that day's widgets. Only an agent that keeps days has it. A day without a panel can't be
// picked, so a person never lands on an empty one.

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const nameOf = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** «Hoy», «Ayer», or the day itself. */
export function dayName(day: string, today = todayIso()): string {
  if (day === today) return 'Hoy';
  if (day === shiftDay(today, -1)) return 'Ayer';
  const name = nameOf(day);
  return name.charAt(0).toLocaleUpperCase('es') + name.slice(1);
}

function Arrow({ to, label, icon, onPick }: { to: string | undefined; label: string; icon: typeof CaretLeft; onPick: (day: string) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !to }}
      disabled={!to}
      onPress={() => to && onPick(to)}
      className={`h-11 w-11 items-center justify-center rounded-full active:opacity-60 ${to ? '' : 'opacity-25'}`}
    >
      <Icon icon={icon} size={20} />
    </Pressable>
  );
}

export function DayPanel({ agentId, agentName, settings, refreshKey }: { agentId: string; agentName: string; settings: WidgetSettings | undefined; /** Changes when something moves in the agent's chat, as the page's (AgentPage.tsx). */ refreshKey: string | null }) {
  const { days, day, panel, failed, retry, pick, reload } = usePhotoDays(agentId);
  useFocusEffect(useCallback(() => void reload(), [reload]));
  useWhenChatMoves(agentId, refreshKey, reload);
  const [detail, setDetail] = useState<Widget | null>(null);
  const widgets = useMemo(() => arrangeWidgets(panel?.blocks ?? [], settings ?? { order: [], widgets: [] }), [panel, settings]);
  const there = useMemo(() => new Set(days), [days]);
  if (!day) return null;
  const at = days.indexOf(day);
  const go = (to: string) => {
    selection();
    pick(to);
  };
  return (
    <View testID="agent-day" className="mt-4">
      <View className="flex-row items-center justify-between">
        <Arrow to={days[at + 1]} label="Día anterior" icon={CaretLeft} onPick={go} />
        <Text testID="day-name" accessibilityRole="header" className="font-display text-title3 text-ink">
          {dayName(day)}
        </Text>
        <Arrow to={days[at - 1]} label="Día siguiente" icon={CaretRight} onPick={go} />
      </View>
      <View className="mb-3 mt-1 flex-row">
        {weekOf(day).map((d, i) => {
          const on = d === day;
          const has = there.has(d);
          return (
            <Pressable
              key={d}
              testID={`day-${d}`}
              accessibilityRole="button"
              accessibilityLabel={`${nameOf(d)}${has ? '' : ', sin datos'}`}
              accessibilityState={{ selected: on, disabled: !has }}
              disabled={!has}
              onPress={() => go(d)}
              className="min-h-11 flex-1 items-center active:opacity-60"
            >
              <Text className="text-caption text-muted">{WEEKDAYS[i]}</Text>
              <View className={`mt-1 h-9 w-9 items-center justify-center rounded-full ${on ? 'bg-accent' : has ? 'bg-card' : ''}`}>
                <Text className={`text-[15px] ${on ? 'font-semibold text-on-accent' : has ? 'font-semibold text-ink' : 'text-muted'}`}>{Number(d.slice(8))}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {panel === undefined ? (
        <View className="min-h-40 items-center justify-center">
          {failed ? (
            <>
              <Text className="mb-3 text-center text-base text-muted">No he podido cargar este día.</Text>
              <Button label="Reintentar" size="small" variant="secondary" onPress={retry} />
            </>
          ) : (
            <ActivityIndicator accessibilityLabel="Cargando el día" />
          )}
        </View>
      ) : widgets.length ? (
        <WidgetGrid widgets={widgets} editing={false} changing={() => false} onOpen={setDetail} onEdit={setDetail} onRemove={() => {}} onReorder={() => {}} />
      ) : (
        <Text className="py-6 text-center text-base text-muted">No hay nada que enseñar de este día.</Text>
      )}
      {panel ? (
        <Text className="ml-1 mt-3 text-caption text-muted">
          Actualizado por {agentName}, {shortTime(panel.updatedAt)}.{panel.error ? ` No he podido leer su última versión: ${panel.error}` : ''}
        </Text>
      ) : null}
      <WidgetDetail widget={detail} onClose={() => setDetail(null)} />
    </View>
  );
}
