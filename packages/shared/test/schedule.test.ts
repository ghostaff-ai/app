import { describe, expect, it } from 'vitest';
import { describeSchedule, describeScheduleWhen, invalidSchedule, scheduleCron, scheduleWhen, type ScheduleWhen, startsPerWeek } from '../src/schedule';

describe('an agent’s own timetable in words', () => {
  it.each([
    ['0 10 * * *', 'Cada día, 10:00'],
    ['30 8 * * 2,5', 'Martes y viernes, 8:30'],
    ['0 8 * * 1,4', 'Lunes y jueves, 8:00'],
    ['0 9 * * 1-5', 'De lunes a viernes, 9:00'],
    ['0 10 * * 3', 'Cada miércoles, 10:00'],
    ['0 10 * * 0', 'Cada domingo, 10:00'],
    ['0 2-5 * * *', 'Cada hora, de 2:00 a 5:00'],
    ['0 8-20/2 * * 1,2,3,4,5', 'Cada 2 horas, de 8:00 a 20:00, de lunes a viernes'],
    ['30 9,17 * * *', 'Cada día a las 9:30 y 17:30'],
    ['0 9,12,17 * * *', 'Cada día a las 9:00, 12:00 y 17:00'],
    ['15 * * * *', 'Cada hora, a los 15 minutos'],
    ['0 * * * *', 'Cada hora, en punto'],
    ['0 9 15 1 *', 'Cada 15 de enero, 9:00'],
    ['30 9 2 * *', 'El día 2 de cada mes, 9:30'],
    ['30 9 2 * 1', 'El día 2 de cada mes y cada lunes, 9:30'],
  ])('%s → %s', (cron, words) => {
    expect(describeSchedule(cron)).toBe(words);
  });

  it.each([null, '', '*/5 * * * *', '0,30 9 * * *', '0 9 * * MON', '0 25 * * *', '0 9 1,15 * *', '0 9 * 1,7 *', 'nonsense'])(
    'says nothing it cannot say plainly: %s',
    (cron) => {
      expect(describeSchedule(cron)).toBeNull();
    },
  );
});

const when = (w: Partial<ScheduleWhen>): ScheduleWhen => ({
  kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7], monthDay: null, hour: 9, minute: 0, everyHours: null, untilHour: null, ...w,
});

describe('an agent’s own timetable from fields, never a typed cron (agent-sheet.md, slice 2)', () => {
  // The same lines public.schedule_cron builds: supabase/tests/database/agent_schedule.test.sql checks them too.
  it.each([
    [when({}), '0 9 * * *'],
    [when({ weekdays: [5, 1], hour: 8, minute: 30 }), '30 8 * * 1,5'],
    [when({ weekdays: [7, 6] }), '0 9 * * 0,6'],
    [when({ kind: 'monthly', monthDay: 2, minute: 30 }), '30 9 2 * *'],
    [when({ kind: 'hours', weekdays: [1, 2, 3, 4, 5], hour: 8, everyHours: 2, untilHour: 20 }), '0 8-20/2 * * 1,2,3,4,5'],
    // The last hour it really starts: from 8 every 2 hours up to 21 is 20.
    [when({ kind: 'hours', hour: 8, everyHours: 2, untilHour: 21 }), '0 8-20/2 * * *'],
    [when({ kind: 'hours', hour: 2, everyHours: 1, untilHour: 5 }), '0 2-5 * * *'],
  ])('%o → %s', (w, cron) => {
    expect(scheduleCron(w)).toBe(cron);
  });

  it('reads back what it builds, so the editor opens on the timetable it has', () => {
    for (const w of [
      when({ weekdays: [1, 5], hour: 8, minute: 30 }),
      when({ kind: 'monthly', weekdays: [1, 2, 3, 4, 5, 6, 7], monthDay: 28 }),
      when({ kind: 'hours', weekdays: [1, 2, 3, 4, 5], hour: 8, everyHours: 2, untilHour: 20 }),
      when({ kind: 'hours', weekdays: [7], hour: 0, minute: 15, everyHours: 6, untilHour: 18 }),
    ]) {
      expect(scheduleWhen(scheduleCron(w))).toEqual(w);
    }
  });

  it('reads Desarrollo’s definition as every hour between two hours', () => {
    expect(scheduleWhen('0 2-5 * * *')).toEqual(when({ kind: 'hours', hour: 2, everyHours: 1, untilHour: 5 }));
  });

  it.each(['0 * * * *', '*/5 * * * *', '0 9 31 * *', '0 9 15 1 *', '0 9 2 * 1', '0 9,10,12 * * *', '0,30 9 * * *', '0 9 * * MON', null])(
    'gives no fields for a line the editor does not offer: %s',
    (cron) => {
      expect(scheduleWhen(cron)).toBeNull();
    },
  );

  it.each([
    [when({ weekdays: [] }), 'Elige al menos un día.'],
    [when({ kind: 'monthly', monthDay: 29 }), 'El día del mes tiene que estar entre 1 y 28.'],
    [when({ kind: 'hours', hour: 9, everyHours: 2, untilHour: 9 }), 'La hora de acabar tiene que ser después de la de empezar.'],
    [when({ kind: 'hours', hour: 9, everyHours: 13, untilHour: 23 }), 'Cada cuántas horas: de 1 a 12.'],
    [when({ kind: 'hours', hour: 9, everyHours: 4, untilHour: 11 }), 'Entre las dos horas no cabe una segunda vez: acorta cada cuántas horas.'],
    [when({ hour: 24 }), 'La hora tiene que estar entre 0 y 23.'],
  ])('refuses %o: %s', (w, why) => {
    expect(invalidSchedule(w)).toBe(why);
    expect(() => scheduleCron(w)).toThrow(why);
  });

  it('says a timetable in the same words as its line', () => {
    const w = when({ kind: 'hours', weekdays: [1, 2, 3, 4, 5], hour: 8, everyHours: 2, untilHour: 21 });
    expect(describeScheduleWhen(w)).toBe('Cada 2 horas, de 8:00 a 20:00, de lunes a viernes');
    expect(describeSchedule(scheduleCron(w))).toBe(describeScheduleWhen(w));
  });
});

describe('how often a timetable starts, for what it costs', () => {
  it('counts each start in a week', () => {
    expect(startsPerWeek(when({ kind: 'hours', weekdays: [1, 2, 3, 4, 5], hour: 8, everyHours: 2, untilHour: 21 }))).toBe(35);
    expect(startsPerWeek(when({ weekdays: [1, 1, 5] }))).toBe(2);
    expect(startsPerWeek(when({ kind: 'monthly', monthDay: 3 }))).toBe(0);
  });
});
