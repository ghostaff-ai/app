import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Horario from '@/app/(app)/horario/[id]';

// An agent's own timetable (agent-sheet.md, slice 2): fields an owner picks, never a typed cron.

const mockSet = jest.fn();
let mockRole: 'owner' | 'member' = 'owner';
let mockAgent: Record<string, unknown> = { id: 'a1', orgId: 'o1', name: 'Desarrollo', runner: 'ghostaff', isMain: false, schedule: '0 2-5 * * *' };
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { back: jest.fn(), push: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: 'a1' }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', role: mockRole } }) }));
jest.mock('@ghostaff/shared/services', () =>
  require('@/test/fakeServices').fakeServices({
    getAgent: jest.fn(async () => mockAgent),
    setAgentSchedule: (...a: unknown[]) => mockSet(...a),
  }),
);

const router = () => jest.requireMock('expo-router').router;

describe('when an agent works on its own', () => {
  beforeEach(() => {
    mockSet.mockReset();
    router().back.mockClear();
    mockRole = 'owner';
    mockAgent = { id: 'a1', orgId: 'o1', name: 'Desarrollo', runner: 'ghostaff', isMain: false, schedule: '0 2-5 * * *' };
  });

  it('opens on the timetable it has, in words', async () => {
    await render(<Horario />);
    expect(await screen.findByText('Cada hora, de 2:00 a 5:00')).toBeOnTheScreen();
    expect(screen.getByTestId('schedule-until').props.value).toBe('5:00');
    expect(screen.getByTestId('schedule-every').props.value).toBe('1');
  });

  it('stores several times a day as fields, says what it costs, and goes back', async () => {
    mockSet.mockResolvedValue('0 8-20/2 * * 1,2,3,4,5');
    await render(<Horario />);
    await screen.findByTestId('schedule-time');
    await fireEvent.press(screen.getByTestId('schedule-day-6'));
    await fireEvent.press(screen.getByTestId('schedule-day-7'));
    await fireEvent.changeText(screen.getByTestId('schedule-time'), '8:00');
    await fireEvent.changeText(screen.getByTestId('schedule-until'), '21');
    await fireEvent.changeText(screen.getByTestId('schedule-every'), '2');
    expect(screen.getByText('Cada 2 horas, de 8:00 a 20:00, de lunes a viernes')).toBeOnTheScreen();
    expect(screen.getByText('Son 35 veces a la semana, y cada una gasta suscripción de Claude.')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByTestId('schedule-save')));
    expect(mockSet).toHaveBeenCalledWith({}, 'a1', { kind: 'hours', weekdays: [1, 2, 3, 4, 5], monthDay: null, hour: 8, minute: 0, everyHours: 2, untilHour: 21 });
    expect(router().back).toHaveBeenCalled();
  });

  it('never saves a timetable that does not hold, and says why next to it', async () => {
    await render(<Horario />);
    await screen.findByTestId('schedule-time');
    await fireEvent.changeText(screen.getByTestId('schedule-until'), '1:00');
    expect(screen.getByText('La hora de acabar tiene que ser después de la de empezar.')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByTestId('schedule-save')));
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('takes the timetable away, so it works only when asked', async () => {
    mockSet.mockResolvedValue(null);
    await render(<Horario />);
    await act(async () => fireEvent.press(await screen.findByTestId('schedule-clear')));
    expect(mockSet).toHaveBeenCalledWith({}, 'a1', null);
  });

  it('says so and stays when the database refuses', async () => {
    mockSet.mockRejectedValue(Object.assign(new Error('only an owner changes when an agent works'), { code: '42501' }));
    await render(<Horario />);
    await act(async () => fireEvent.press(await screen.findByTestId('schedule-save')));
    expect(await screen.findByText(/No se ha guardado/)).toBeOnTheScreen();
    expect(router().back).not.toHaveBeenCalled();
  });

  it('says a timetable from its definition it cannot edit is replaced on saving', async () => {
    mockAgent = { ...mockAgent, schedule: '*/30 * * * *' };
    await render(<Horario />);
    expect(await screen.findByTestId('schedule-unreadable')).toBeOnTheScreen();
  });

  it('says an agent without a timetable works only when asked, so the fields read as a suggestion', async () => {
    mockAgent = { ...mockAgent, schedule: null };
    await render(<Horario />);
    expect(await screen.findByTestId('schedule-none')).toBeOnTheScreen();
    expect(screen.queryByTestId('schedule-clear')).toBeNull();
  });

  it('lets only an owner change it', async () => {
    mockRole = 'member';
    await render(<Horario />);
    expect(await screen.findByText('Su horario lo cambia quien es propietario')).toBeOnTheScreen();
    expect(screen.queryByTestId('schedule-save')).toBeNull();
  });

  it('opens its scheduled tasks from here', async () => {
    await render(<Horario />);
    await fireEvent.press(await screen.findByText('Tareas programadas'));
    expect(router().push).toHaveBeenCalledWith('/tareas-programadas/a1');
  });
});
