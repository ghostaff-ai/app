import type { PlanMilestone } from '@ghostaff/shared';
import { type ReactNode, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CaretDown, CaretLeft, CaretRight, CaretUp, Check, Icon } from '@/components/icons';
import { shortDate } from '@/lib/format';
import { selection } from '@/lib/haptics';
import { monthLabel, type OwnerChoice } from '@/lib/plan';
import { usePalette } from '@/lib/theme';
import { OwnerFace } from './OwnerFace';

// What a task asks (roadmap.md, design 6), the same on a new task, an open one and a proposal: who does it
// (people and agents in one list), its milestone and its day. Who is always in view; milestone and day sit
// folded in a row each, which opens its choices under it.

/** «Quién la hace»: a pill per person and agent, its face and name; the chosen one again clears it. */
export function OwnerPicker({ choices, value, onChange, testID = 'plan-owner' }: { choices: readonly OwnerChoice[]; value: string | null; onChange: (c: OwnerChoice | null) => void; testID?: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Quién la hace" className="flex-row flex-wrap gap-2">
      {choices.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            testID={`${testID}-${o.key}`}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ checked: on }}
            onPress={() => {
              selection();
              onChange(on ? null : o);
            }}
            className={`min-h-11 flex-row items-center gap-1.5 rounded-full border-[1.5px] py-1 pl-1 pr-3.5 ${on ? 'border-accent bg-accent' : 'border-line bg-card active:opacity-70'}`}
          >
            <View className="h-[30px] w-[30px] items-center justify-center overflow-hidden rounded-full bg-sunk">
              <OwnerFace look={o.look} size={30} />
            </View>
            <Text className={`text-[14px] font-semibold ${on ? 'text-on-accent' : 'text-ink'}`}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A folded choice: its name and what is chosen; a tap opens the choices under it. */
export function FoldRow({
  label,
  value,
  open,
  onToggle,
  first,
  disabled,
  testID,
  children,
}: {
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  first?: boolean;
  disabled?: boolean;
  testID?: string;
  children: ReactNode;
}) {
  const c = usePalette();
  return (
    <View className={first ? '' : 'border-t border-line'}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        accessibilityState={{ expanded: open, disabled: !!disabled }}
        onPress={onToggle}
        disabled={disabled}
        className="min-h-[50px] flex-row items-center justify-between px-3.5 active:bg-sunk hover:bg-sunk"
      >
        <Text className="text-[15px] text-muted">{label}</Text>
        <View className="ml-3 shrink flex-row items-center gap-1.5">
          <Text className="shrink text-[15px] font-semibold text-ink" numberOfLines={1}>
            {value}
          </Text>
          <Icon icon={open ? CaretUp : CaretDown} size={14} color={c.muted} weight="bold" />
        </View>
      </Pressable>
      {open ? <View className="px-3.5 pb-3.5">{children}</View> : null}
    </View>
  );
}

/** The milestone a task goes to: none, or one on the strip. */
export function MilestoneChoices({ milestones, value, onChange, today }: { milestones: readonly PlanMilestone[]; value: string | null; onChange: (id: string | null) => void; today: string }) {
  const c = usePalette();
  const options: { id: string | null; label: string }[] = [{ id: null, label: 'Sin hito' }, ...milestones.map((m) => ({ id: m.id, label: `${m.title} · ${monthLabel(m.month, today)}` }))];
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Hito">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id ?? '-'}
            testID={`plan-milestone-${o.id ?? 'none'}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => {
              selection();
              onChange(o.id);
            }}
            className="min-h-11 flex-row items-center justify-between rounded-xl px-2 active:bg-sunk hover:bg-sunk"
          >
            <Text className={`shrink text-[15px] text-ink ${on ? 'font-semibold' : ''}`}>{o.label}</Text>
            {on ? <Icon icon={Check} size={18} color={c.ink} weight="bold" /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const WEEK = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** «Para cuándo»: a month of days to pick one from, and «Sin fecha». Weeks start on Monday, as in Spain. */
export function DueCalendar({ value, onChange, today }: { value: string | null; onChange: (day: string | null) => void; today: string }) {
  const c = usePalette();
  const start = value ?? today;
  const [shown, setShown] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) });
  const days = new Date(Date.UTC(shown.y, shown.m, 0)).getUTCDate();
  // Monday is 0.
  const lead = (new Date(Date.UTC(shown.y, shown.m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const move = (by: number) => setShown(({ y, m }) => ({ y: m + by > 12 ? y + 1 : m + by < 1 ? y - 1 : y, m: ((m + by + 11) % 12) + 1 }));
  return (
    <View testID="plan-calendar">
      <View className="flex-row items-center justify-between">
        <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior" onPress={() => move(-1)} className="h-11 w-11 items-center justify-center rounded-full active:bg-sunk hover:bg-sunk">
          <Icon icon={CaretLeft} size={16} color={c.ink} weight="bold" />
        </Pressable>
        <Text accessibilityRole="header" className="text-[15px] font-semibold text-ink">
          {monthLabel(iso(shown.y, shown.m, 1).slice(0, 7), today)}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Mes siguiente" onPress={() => move(1)} className="h-11 w-11 items-center justify-center rounded-full active:bg-sunk hover:bg-sunk">
          <Icon icon={CaretRight} size={16} color={c.ink} weight="bold" />
        </Pressable>
      </View>
      <View className="mt-1 flex-row">
        {WEEK.map((d) => (
          <Text key={d} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="flex-1 text-center text-caption text-muted">
            {d}
          </Text>
        ))}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Día" className="mt-1 flex-row flex-wrap">
        {cells.map((d, i) => {
          if (d === null) return <View key={`x${i}`} style={{ width: `${100 / 7}%` }} className="h-11" />;
          const day = iso(shown.y, shown.m, d);
          const on = day === value;
          const isToday = day === today;
          return (
            <View key={day} style={{ width: `${100 / 7}%` }} className="h-11 items-center justify-center">
              <Pressable
                testID={`plan-day-${day}`}
                accessibilityRole="radio"
                accessibilityLabel={shortDate(day)}
                accessibilityState={{ checked: on }}
                onPress={() => {
                  selection();
                  onChange(day);
                }}
                className={`h-10 w-10 items-center justify-center rounded-full ${on ? 'bg-accent' : isToday ? 'border border-line' : 'active:bg-sunk hover:bg-sunk'}`}
              >
                <Text className={`text-[15px] ${on ? 'font-semibold text-on-accent' : 'text-ink'}`}>{d}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      {value ? (
        <Pressable accessibilityRole="button" onPress={() => onChange(null)} className="mt-1 min-h-11 items-center justify-center rounded-xl active:bg-sunk hover:bg-sunk">
          <Text className="text-[15px] font-semibold text-ink">Sin fecha</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A day as a folded row says it: «24 dic», or «Sin fecha». */
export const dueValue = (day: string | null) => (day ? shortDate(day) : 'Sin fecha');
