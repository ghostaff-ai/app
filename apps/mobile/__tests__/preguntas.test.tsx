import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Routine } from '@ghostaff/shared';
import { clearCache, setCacheOwner, writeCache } from '@/lib/cache';
import Preguntas from '@/app/(app)/(tabs)/empresa/preguntas';

// «Preguntas de Dirección»: a switch turns the moment it is touched (AGENTS.md, «It feels instant»), and goes back
// with why if the database refuses.

const mockCreate = jest.fn();
const mockPause = jest.fn();
const mockList = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return { useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]), Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } };
});
jest.mock('@/lib/haptics', () => ({ selection: jest.fn() }));
jest.mock('@/lib/tabs', () => ({ useTabStackScreenTop: () => 0 }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1', kind: 'personal' } }) }));
jest.mock('@/lib/hooks/useAgents', () => ({ useAgents: () => ({ items: [{ id: 'a1', main: true }], loading: false }) }));
jest.mock('@ghostaff/shared/services', () => ({
  listRoutines: () => mockList(),
  isMainAgent: (a: { main?: boolean }) => !!a.main,
  createCheckIn: (...a: unknown[]) => mockCreate(...a),
  setRoutinePaused: (...a: unknown[]) => mockPause(...a),
}));

const toggle = () => screen.getByTestId('check-in-dia-switch');

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockReset().mockResolvedValue([]);
  setCacheOwner('me');
});
afterEach(async () => {
  await clearCache();
  setCacheOwner(null);
});

/** The list answering when the test says. */
const pendingList = () => {
  let settle!: { resolve: (r: Routine[]) => void; reject: (e: Error) => void };
  mockList.mockReturnValueOnce(new Promise<Routine[]>((resolve, reject) => (settle = { resolve, reject })));
  return settle;
};

it('turns on at once, before the database answers', async () => {
  mockCreate.mockReturnValue(new Promise(() => {}));
  await render(<Preguntas />);
  expect(toggle().props.value).toBe(false);
  await fireEvent(toggle(), 'valueChange', true);
  expect(mockCreate).toHaveBeenCalledWith({}, 'a1', 'dia');
  expect(toggle().props.value).toBe(true);
});

it('goes back off with why when it is refused', async () => {
  let refuse: (e: Error) => void = () => {};
  mockCreate.mockReturnValue(new Promise((_, rej) => (refuse = rej)));
  await render(<Preguntas />);
  await fireEvent(toggle(), 'valueChange', true);
  await act(async () => refuse(new Error('sin red')));
  expect(toggle().props.value).toBe(false);
  expect(screen.getByText('No se ha guardado. Vuelve a intentarlo en un momento.')).toBeTruthy();
});

describe('while the questions are read again', () => {
  const on = { id: 'r1', orgId: 'o1', agentId: 'a1', createdBy: 'me', title: 't', instruction: 'i', timezone: 'Europe/Madrid', paused: false, pausedReason: null, checkIn: 'dia', duty: null, days: [1], hour: 21, minute: 0 } as unknown as Routine;
  const KEY = 'routines:o1:a1';

  it('shows what it had, also when that is none', async () => {
    writeCache(KEY, []);
    const list = pendingList();
    await render(<Preguntas />);
    expect(toggle().props.value).toBe(false);
    await act(async () => list.resolve([on]));
    expect(toggle().props.value).toBe(true);
  });

  it('waits for the first read, with nothing kept', async () => {
    const list = pendingList();
    await render(<Preguntas />);
    expect(screen.queryByTestId('check-in-dia-switch')).toBeNull();
    await act(async () => list.resolve([on]));
    expect(toggle().props.value).toBe(true);
  });

  it('keeps the switches on screen after one is turned', async () => {
    mockCreate.mockResolvedValue(undefined);
    await render(<Preguntas />);
    const list = pendingList();
    await fireEvent(toggle(), 'valueChange', true);
    expect(toggle().props.value).toBe(true);
    await act(async () => list.resolve([on]));
    expect(toggle().props.value).toBe(true);
    expect(toggle().props.disabled).toBe(false);
  });

  it('a read from before the change, landing after it, does not turn it back', async () => {
    writeCache(KEY, []);
    mockCreate.mockResolvedValue(undefined);
    const before = pendingList();
    await render(<Preguntas />);
    mockList.mockResolvedValue([on]);
    await fireEvent(toggle(), 'valueChange', true);
    await act(async () => before.resolve([]));
    expect(toggle().props.value).toBe(true);
    expect(toggle().props.disabled).toBe(false);
  });

  it('shows «Reintentar» at work after a failed read', async () => {
    mockList.mockRejectedValueOnce(new Error('sin red'));
    await render(<Preguntas />);
    const retry = await screen.findByText('Reintentar');
    const list = pendingList();
    await fireEvent.press(retry);
    expect(screen.queryByText('Reintentar')).toBeNull();
    expect(screen.queryByTestId('check-in-dia-switch')).toBeNull();
    await act(async () => list.resolve([]));
    expect(toggle().props.value).toBe(false);
  });
});
