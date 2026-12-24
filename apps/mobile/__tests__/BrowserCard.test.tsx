import type { BrowserPart } from '@ghostaff/shared';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { BrowserCard } from '@/components/chat/BrowserCard';

// The card an agent's «necesito_persona» posts in its chat: the button is the asked person's alone.

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));

const NOW = new Date('2026-12-20T10:00:00.000Z');
const part = (o: Partial<BrowserPart> = {}): BrowserPart => ({
  type: 'navegador',
  handoffId: 'h1',
  motivo: 'Necesito que inicies sesión en el banco',
  personId: 'u1',
  personName: 'Ana',
  status: 'waiting',
  openBy: new Date(NOW.getTime() + 7 * 60_000).toISOString(),
  controlUntil: null,
  ...o,
});

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  (router.push as jest.Mock).mockClear();
});
afterEach(() => jest.useRealTimers());

it('waiting, for its person: the motivo, the minutes left and a button to the screen', async () => {
  await render(<BrowserCard part={part()} me="u1" />);
  expect(screen.getByText('Necesito que inicies sesión en el banco')).toBeOnTheScreen();
  expect(screen.getByText('Te queda 7 min')).toBeOnTheScreen();
  fireEvent.press(screen.getByRole('button', { name: 'Abrir navegador' }));
  expect(router.push).toHaveBeenCalledWith('/navegador/h1');
});

it('rounds a part minute up and never goes below 0', async () => {
  await render(<BrowserCard part={part({ openBy: new Date(NOW.getTime() + 61_000).toISOString() })} me="u1" />);
  expect(screen.getByText('Te queda 2 min')).toBeOnTheScreen();
  await act(async () => {
    jest.advanceTimersByTime(10 * 60_000);
  });
  expect(screen.getByText('Te queda 0 min')).toBeOnTheScreen();
});

it('live, for its person: says it is open on their phone, with the button', async () => {
  await render(<BrowserCard part={part({ status: 'live', controlUntil: new Date(NOW.getTime() + 60_000).toISOString() })} me="u1" />);
  expect(screen.getByText('Abierto en tu móvil')).toBeOnTheScreen();
  expect(screen.queryByText(/Te queda/)).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Abrir navegador' }));
  expect(router.push).toHaveBeenCalledWith('/navegador/h1');
});

it.each([
  ['done', 'Hecho'],
  ['cancelled', 'No se pudo'],
  ['expired', 'Caducado'],
] as const)('%s says %s, with no button', async (status, words) => {
  await render(<BrowserCard part={part({ status })} me="u1" />);
  expect(screen.getByText(words)).toBeOnTheScreen();
  expect(screen.queryByRole('button')).toBeNull();
});

it('another member sees who was asked and no button', async () => {
  await render(<BrowserCard part={part()} me="u2" />);
  expect(screen.getByText('Se lo ha pedido a Ana')).toBeOnTheScreen();
  expect(screen.queryByRole('button')).toBeNull();
});

it('tells a screen reader who is needed: its person, or the one asked', async () => {
  const { rerender } = await render(<BrowserCard part={part()} me="u1" />);
  expect(screen.getByLabelText('Te necesita para tomar su navegador')).toBeOnTheScreen();
  await rerender(<BrowserCard part={part()} me="u2" />);
  expect(screen.getByLabelText('Necesita que Ana tome su navegador')).toBeOnTheScreen();
  await rerender(<BrowserCard part={part({ personName: null })} me="u2" />);
  expect(screen.getByLabelText('Necesita que otra persona tome su navegador')).toBeOnTheScreen();
});

it('names nobody in particular when the person has no name', async () => {
  await render(<BrowserCard part={part({ personName: null })} me="u2" />);
  expect(screen.getByText('Se lo ha pedido a otra persona')).toBeOnTheScreen();
});
