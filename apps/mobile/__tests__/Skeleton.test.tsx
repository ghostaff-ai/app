// The shapes a screen draws while it loads (app-speed.md, step 7): none for a wait too short to notice, still with
// reduced motion, said once to a screen reader, and timed as the spinner was.
import { act, render, screen } from '@testing-library/react-native';
import { Animated, StyleSheet, Text } from 'react-native';
import { ChatShapes, EmptyShapes, QUIET_MS, Skeleton } from '@/components/Skeleton';
import { noteWhere, resetWaits } from '@/lib/waits';

const mockCount = jest.fn();
jest.mock('@/lib/usage', () => ({ count: (...a: unknown[]) => mockCount(...a) }));
let mockReduced = false;
jest.mock('@/lib/motion', () => ({ useReducedMotion: () => mockReduced }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const hidden = { includeHiddenElements: true };
const opacity = () => StyleSheet.flatten(screen.getByTestId('skeleton-shapes', hidden).props.style).opacity;
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  mockCount.mockClear();
  mockReduced = false;
  resetWaits();
});
afterEach(() => jest.useRealTimers());

it('shows nothing until the wait is long enough to notice, and says «Cargando» then', async () => {
  const moves = jest.spyOn(Animated, 'timing');
  await render(<EmptyShapes />);
  await pass(QUIET_MS - 1);
  expect(opacity()).toBe(0);
  expect(moves).not.toHaveBeenCalled();
  expect(screen.queryByText('Cargando')).toBeNull();
  await pass(300);
  expect(moves).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 1 }));
  moves.mockRestore();
  expect(screen.getAllByText('Cargando')).toHaveLength(1);
});

it('keeps the shapes from the screen reader', async () => {
  await render(
    <Skeleton>
      <Text>forma</Text>
    </Skeleton>,
  );
  await pass(QUIET_MS);
  expect(screen.queryByText('forma')).toBeNull();
  expect(screen.getByText('forma', hidden)).toBeTruthy();
});

it('stays still with reduced motion', async () => {
  mockReduced = true;
  const moves = jest.spyOn(Animated, 'timing');
  await render(<EmptyShapes />);
  await pass(QUIET_MS);
  expect(opacity()).toBe(1);
  await pass(1500);
  expect(opacity()).toBe(1);
  expect(moves).not.toHaveBeenCalled();
  moves.mockRestore();
});

it('breathes without going back to nothing each time round', async () => {
  const loop = jest.spyOn(Animated, 'loop');
  await render(<EmptyShapes />);
  await pass(QUIET_MS);
  expect(loop).toHaveBeenCalledWith(expect.anything(), { iterations: -1, resetBeforeIteration: false });
  loop.mockRestore();
});

it('takes over from another without a gap, as a chat’s second wait does', async () => {
  const { rerender } = await render(<ChatShapes key="agent" composer />);
  await pass(QUIET_MS + 300);
  await rerender(<ChatShapes key="messages" />);
  expect(opacity()).toBeGreaterThan(0);
});

it('times the wait as the spinner does', async () => {
  noteWhere('o1', 'chat');
  const { unmount } = await render(<ChatShapes />);
  await pass(1500);
  await unmount();
  expect(mockCount).toHaveBeenCalledWith('o1', 'screen_waited', { screen: 'chat', wait: 'under_3s' });
});
