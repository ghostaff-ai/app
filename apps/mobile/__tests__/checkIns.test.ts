import type { Routine } from '@ghostaff/shared';
import { checkInRows } from '@/lib/checkIns';

const routine = (over: Partial<Routine>): Routine => ({
  id: 'r1',
  orgId: 'o',
  agentId: 'dir',
  createdBy: 'ana',
  title: '¿Cómo has dormido?',
  instruction: 'Pregúntame cómo he dormido.',
  kind: 'days',
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  monthDay: null,
  hour: 8,
  minute: 30,
  timezone: 'Europe/Madrid',
  paused: false,
  pausedReason: null,
  checkIn: 'sueno',
  duty: null,
  lastFiredAt: '',
  createdAt: '',
  ...over,
});

describe('Preguntas de Dirección', () => {
  it('lists the whole catalogue off, with its own hours', () => {
    const rows = checkInRows([], 'ana');
    expect(rows.map((r) => r.check.key)).toEqual(['dia', 'semana', 'preocupa', 'gastos', 'sueno', 'entreno']);
    expect(rows.every((r) => !r.on)).toBe(true);
    expect(rows[0]!.when).toBe('De lunes a viernes, 21:00');
  });

  it('shows a question on at the hour the person picked, and a paused one off but keeping it', () => {
    expect(checkInRows([routine({})], 'ana')[4]).toMatchObject({ on: true, when: 'Cada día, 8:30' });
    expect(checkInRows([routine({ paused: true })], 'ana')[4]).toMatchObject({ on: false, when: 'Cada día, 8:30' });
  });

  it('ignores ordinary routines and anyone else’s', () => {
    expect(checkInRows([routine({ checkIn: null }), routine({ createdBy: 'otra' })], 'ana').every((r) => !r.on && !r.routine)).toBe(true);
  });
});
