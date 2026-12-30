import type { AgentPhotoDay } from '@ghostaff/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DayPanel, dayName } from '@/components/photo/DayPanel';
import { shiftDay, weekOf } from '@/lib/format';

// An agent's panel by day (agent-photo.md, «Days»).

let mockDays: string[] = [];
let mockFails = false;
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => {}), selectionAsync: jest.fn(async () => {}), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    listAgentPhotoDays: async () => mockDays,
    getAgentPhotoDay: async (_c: unknown, agentId: string, day: string): Promise<AgentPhotoDay> => {
      if (mockFails) throw new Error('sin red');
      return { agentId, day, blocks: [{ kind: 'figure', title: `Pasos ${day.slice(8)}`, value: 1, unit: null, change: null, period: null }], skipped: [], updatedAt: '2026-12-30T09:00:00Z', error: null };
    },
  }),
);
const draw = () => render(<DayPanel agentId="a" agentName="Salud" settings={undefined} refreshKey={null} />);

beforeEach(() => {
  mockDays = ['2026-12-30', '2026-12-28', '2026-12-20'];
  mockFails = false;
});

it('opens on the newest day, and goes to the ones that have a panel', async () => {
  await draw();
  await waitFor(() => expect(screen.getAllByLabelText(/Pasos 30/).length).toBeGreaterThan(0));
  expect(screen.getByLabelText('Día siguiente')).toBeDisabled();
  expect(screen.getByTestId('day-2026-12-29')).toBeDisabled();
  await fireEvent.press(screen.getByLabelText('Día anterior'));
  await waitFor(() => expect(screen.getAllByLabelText(/Pasos 28/).length).toBeGreaterThan(0));
  // Across a week with nothing in between, the strip follows.
  await fireEvent.press(screen.getByLabelText('Día anterior'));
  await waitFor(() => expect(screen.getByTestId('day-2026-12-20')).toBeSelected());
  expect(screen.getByLabelText('Día anterior')).toBeDisabled();
});

it('is not there for an agent that keeps no days', async () => {
  mockDays = [];
  await draw();
  expect(screen.queryByTestId('agent-day')).toBeNull();
});

it('a day that can’t be read says so, and is tried again', async () => {
  mockFails = true;
  await draw();
  await waitFor(() => expect(screen.getByText('No he podido cargar este día.')).toBeOnTheScreen());
  mockFails = false;
  await fireEvent.press(screen.getByText('Reintentar'));
  await waitFor(() => expect(screen.getAllByLabelText(/Pasos 30/).length).toBeGreaterThan(0));
});

it('days are named and counted by the calendar', () => {
  expect([dayName('2026-12-30', '2026-12-30'), dayName('2026-12-29', '2026-12-30'), dayName('2026-12-28', '2026-12-30')]).toEqual(['Hoy', 'Ayer', 'Lunes, 28 de diciembre']);
  expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
  expect(weekOf('2027-01-03')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
});
