import type { ListItem } from '@ghostaff/shared';
import { dueChip, durationLabel, tellList, whenLabel } from '@/lib/widgetWords';

// The words of what a widget tells beyond its numbers (widget-content.md).

const local = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe('when something happened or will', () => {
  const now = local(2026, 12, 30, 22, 15);
  it('names the days around today and dates the rest', () => {
    expect(whenLabel(local(2026, 12, 30, 7, 42), now)).toBe('hoy 07:42');
    expect(whenLabel(local(2026, 12, 29, 19, 5), now)).toBe('ayer 19:05');
    expect(whenLabel(local(2026, 12, 31, 7, 30), now)).toBe('mañana 07:30');
    expect(whenLabel(local(2027, 1, 2, 9, 0), now)).toBe('sáb 2 09:00');
    expect(whenLabel(local(2027, 1, 15, 9, 0), now)).toBe('15 ene 09:00');
    expect(whenLabel(local(2026, 12, 20, 9, 0), now)).toBe('20 dic 09:00');
  });
});

describe('how long a run took', () => {
  it('says minutes, then hours, and nothing when it can’t be known', () => {
    const from = '2026-12-30T06:38:00Z';
    expect(durationLabel(from, '2026-12-30T06:38:20Z')).toBe('<1 min');
    expect(durationLabel(from, '2026-12-30T06:42:10Z')).toBe('4 min');
    expect(durationLabel(from, '2026-12-30T07:50:00Z')).toBe('1 h 12 min');
    expect(durationLabel(from, '2026-12-30T08:38:00Z')).toBe('2 h');
    expect(durationLabel(from, null)).toBeNull();
    expect(durationLabel(from, '2026-12-30T06:00:00Z')).toBeNull();
  });
});

describe('when an item is due', () => {
  it('is late only once its day has passed', () => {
    expect(dueChip('2026-12-28', '2026-12-30')).toEqual({ text: 'vencida 28 dic', late: true });
    expect(dueChip('2026-12-30', '2026-12-30')).toEqual({ text: 'hoy', late: false });
    expect(dueChip('2026-12-31', '2026-12-30')).toEqual({ text: 'mañana', late: false });
    expect(dueChip('2027-01-01', '2026-12-30')).toEqual({ text: 'vie 1', late: false });
    expect(dueChip('2027-02-10', '2026-12-30')).toEqual({ text: '10 feb', late: false });
  });
});

describe('a list as a widget tells it', () => {
  const item = (title: string, more: Partial<ListItem> = {}): ListItem => ({ title, detail: null, state: null, ...more });
  it('counts what is done, sets apart what waits, and puts first what failed and what is due sooner', () => {
    const told = tellList([
      item('sin fecha'),
      item('hecha', { state: 'done' }),
      item('enero', { due: '2027-01-04', state: 'planned' }),
      item('espera', { state: 'waiting' }),
      item('diciembre', { due: '2026-12-28' }),
      item('falló', { state: 'failed' }),
      item('otra sin fecha'),
    ]);
    expect([told.done, told.total]).toEqual([1, 7]);
    expect(told.waiting.map((i) => i.title)).toEqual(['espera']);
    expect(told.open.map((i) => i.title)).toEqual(['falló', 'diciembre', 'enero', 'sin fecha', 'otra sin fecha']);
  });
});
