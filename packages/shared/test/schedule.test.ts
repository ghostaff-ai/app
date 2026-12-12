import { describe, expect, it } from 'vitest';
import { describeSchedule } from '../src/schedule';

describe('an agent’s own timetable in words', () => {
  it.each([
    ['0 10 * * *', 'Cada día, 10:00'],
    ['30 8 * * 2,5', 'Martes y viernes, 8:30'],
    ['0 8 * * 1,4', 'Lunes y jueves, 8:00'],
    ['0 9 * * 1-5', 'De lunes a viernes, 9:00'],
    ['0 10 * * 3', 'Cada miércoles, 10:00'],
    ['0 10 * * 0', 'Cada domingo, 10:00'],
    ['0 2-5 * * *', 'Cada día a las 2:00, 3:00, 4:00 y 5:00'],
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
