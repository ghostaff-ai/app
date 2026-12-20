import { describeError, describeSchedule, describeScheduleWhen, invalidSchedule, type ScheduleKind, type ScheduleWhen, scheduleWhen, startsPerWeek, type Weekday } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { getAgent, setAgentSchedule } from '@ghostaff/shared/services';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { DayPicker } from '@/components/DayPicker';
import { Button, ErrorText, Field, ListRow, ListSection, Loading, Notice, Segmented } from '@/components/ui';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { parseClock } from '@/lib/routines';
import { supabase } from '@/lib/supabase';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// An agent's own timetable (agent-sheet.md, slice 2), opened from «Cuándo trabaja» on its screen: when it
// works on its own, on the work its job says, with nobody asking. The same choices as a routine (some days,
// or once a month, at an hour) plus several times a day (every N hours between two hours). The database
// builds the line from these fields (set_agent_schedule); owners only, and Dirección proposes the same
// change with settings_agent_schedule. Its scheduled tasks, which people ask for, are one row below.

export default function Horario() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [kind, setKind] = useState<ScheduleKind>('days');
  const [weekdays, setWeekdays] = useState<Weekday[]>([1, 2, 3, 4, 5]);
  const [monthDay, setMonthDay] = useState('1');
  const [time, setTime] = useState('9:00');
  const [until, setUntil] = useState('20:00');
  const [every, setEvery] = useState('2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A late answer about another agent is dropped.
  const current = useRef(id);
  current.current = id;

  useEffect(() => {
    if (!id) return;
    getAgent(supabase, id)
      .then((a) => {
        if (current.current !== id) return;
        setAgent(a);
        const w = scheduleWhen(a?.schedule ?? null);
        if (!w) return;
        setKind(w.kind);
        setWeekdays(w.weekdays);
        setMonthDay(String(w.monthDay ?? 1));
        setTime(`${w.hour}:${String(w.minute).padStart(2, '0')}`);
        if (w.kind === 'hours') {
          setUntil(`${w.untilHour}:00`);
          setEvery(String(w.everyHours));
        }
      })
      .catch((e) => {
        if (current.current !== id) return;
        setError(describeError(e).text);
        setAgent(null);
      });
  }, [id]);

  if (agent === undefined) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={error ?? undefined} />;
  if (active?.role !== 'owner' || active.id !== agent.orgId) {
    return <Notice title="Su horario lo cambia quien es propietario" body="O Dirección, con su permiso." />;
  }
  if (agent.runner !== 'ghostaff' && !agent.isMain) {
    return <Notice title={`${agent.name} no tiene horario propio`} body="Trabaja solo con las tareas programadas que le pidan." />;
  }

  const clock = parseClock(time);
  const last = parseClock(until);
  const when: ScheduleWhen | null = clock
    ? {
        kind,
        weekdays,
        monthDay: kind === 'monthly' ? Number(monthDay) : null,
        ...clock,
        everyHours: kind === 'hours' ? Number(every) : null,
        untilHour: kind === 'hours' ? (last?.hour ?? -1) : null,
      }
    : null;
  const problem = !clock ? 'Escribe la hora así: 9:00.' : kind === 'hours' && !last ? 'Escribe la hora de acabar así: 20:00.' : when ? invalidSchedule(when) : null;
  const times = when && !problem ? startsPerWeek(when) : 0;
  // A line the editor does not offer (from its definition): saving replaces it, and the screen says so.
  const unreadable = agent.schedule && !scheduleWhen(agent.schedule) ? (describeSchedule(agent.schedule) ?? 'un horario propio') : null;

  const save = async (next: ScheduleWhen | null) => {
    setBusy(true);
    setError(null);
    try {
      await setAgentSchedule(supabase, agent.id, next);
      router.back();
    } catch (e) {
      setError(`No se ha guardado. ${describeError(e).text}`);
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16" keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Cuándo trabaja' }} />
      <Text className="mt-4 text-base text-muted">
        {agent.name} se pone solo con su trabajo a estas horas, sin que nadie se lo pida. Hora de Madrid.
      </Text>
      {/* What it has now, when the fields below are not it: none (they are a suggestion), or a line they cannot show. */}
      {!agent.schedule ? (
        <Text testID="schedule-none" className="mt-2 text-footnote text-muted">
          Ahora no tiene horario: trabaja solo cuando se lo piden. Si guardas uno, cada vez que empiece gasta suscripción de Claude.
        </Text>
      ) : unreadable ? (
        <Text testID="schedule-unreadable" className="mt-2 text-footnote text-muted">
          Ahora: {unreadable}. Al guardar, lo cambias por este.
        </Text>
      ) : null}

      <View className="mt-6">
        <Segmented<ScheduleKind>
          label="Cada cuánto"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'days', label: 'Unos días', testID: 'schedule-kind-days' },
            { value: 'hours', label: 'Varias veces', accessibilityLabel: 'Varias veces al día', testID: 'schedule-kind-hours' },
            { value: 'monthly', label: 'Cada mes', testID: 'schedule-kind-monthly' },
          ]}
        />
      </View>
      {kind === 'monthly' ? (
        <Field
          testID="schedule-month-day"
          label="Día del mes"
          hint="Del 1 al 28, para que lo tengan todos los meses."
          value={monthDay}
          onChangeText={setMonthDay}
          keyboardType="number-pad"
          maxLength={2}
        />
      ) : (
        <DayPicker value={weekdays} onChange={setWeekdays} testIDPrefix="schedule-day" />
      )}
      <Field
        testID="schedule-time"
        label={kind === 'hours' ? 'Desde' : 'Hora'}
        placeholder="9:00"
        value={time}
        onChangeText={setTime}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
      />
      {kind === 'hours' ? (
        <>
          <Field
            testID="schedule-until"
            label="Hasta"
            hint="La última hora a la que empieza, como mucho; los minutos son siempre los de «Desde»."
            placeholder="20:00"
            value={until}
            onChangeText={setUntil}
            keyboardType="numbers-and-punctuation"
            maxLength={5}
          />
          <Field testID="schedule-every" label="Cada cuántas horas" hint="De 1 a 12." value={every} onChangeText={setEvery} keyboardType="number-pad" maxLength={2} />
        </>
      ) : null}
      <Text testID="schedule-when" className={`mt-3 text-footnote ${problem ? 'text-no' : 'text-muted'}`}>
        {problem ?? (when ? describeScheduleWhen(when) : '')}
      </Text>
      {times > 7 ? (
        <Text testID="schedule-cost" className="mt-1 text-footnote text-muted">
          Son {times} veces a la semana, y cada una gasta suscripción de Claude.
        </Text>
      ) : null}

      <View className="mt-8">
        <Button testID="schedule-save" label="Guardar horario" onPress={() => when && !problem && void save(when)} disabled={!!problem || busy} busy={busy} />
      </View>
      {agent.schedule ? (
        <View className="mt-3">
          <Button testID="schedule-clear" label="Que trabaje solo cuando se lo pidan" variant="plain" onPress={() => void save(null)} disabled={busy} />
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>

      <ListSection footer="Cuenta desde ahora: un cambio nunca empieza por una hora ya pasada.">
        <ListRow
          testID="schedule-routines"
          title="Tareas programadas"
          subtitle="Lo que la gente le pide hacer a una hora, además de esto"
          chevron
          onPress={() => router.push(`/tareas-programadas/${agent.id}`)}
        />
      </ListSection>
    </KeyboardScroll>
  );
}
