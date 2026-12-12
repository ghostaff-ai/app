import { ALL_WEEKDAYS, DAY_LETTER, DAY_NAMES, type Weekday } from '@ghostaff/shared';
import { Pressable, Text, View } from 'react-native';
import { selection } from '@/lib/haptics';

// The seven days as round toggles, for a routine (tarea-programada.tsx) and an agent's own timetable
// (horario/[id].tsx). Always on one row: 44 px each where they fit (a 375 px phone), a little smaller
// only on narrower ones.

export function DayPicker({ value, onChange, testIDPrefix }: { value: readonly Weekday[]; onChange: (days: Weekday[]) => void; testIDPrefix: string }) {
  const toggle = (d: Weekday) => {
    selection();
    onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort((a, b) => a - b));
  };
  return (
    <View accessibilityLabel="Días de la semana" className="mt-3 max-w-[356px] flex-row justify-between gap-1">
      {ALL_WEEKDAYS.map((d) => {
        const on = value.includes(d);
        return (
          <Pressable
            key={d}
            testID={`${testIDPrefix}-${d}`}
            accessibilityRole="checkbox"
            accessibilityLabel={DAY_NAMES[d]}
            accessibilityState={{ checked: on }}
            onPress={() => toggle(d)}
            hitSlop={2}
            className={`aspect-square max-w-11 flex-1 items-center justify-center rounded-full ${on ? 'bg-accent' : 'bg-sunk active:opacity-70'}`}
          >
            <Text className={`text-[15px] ${on ? 'font-semibold text-on-accent' : 'text-ink'}`}>{DAY_LETTER[d]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
