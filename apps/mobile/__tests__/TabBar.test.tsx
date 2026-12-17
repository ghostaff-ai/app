import { fireEvent, render, screen } from '@testing-library/react-native';
import { Buildings, SealCheck, UsersThree } from '@/components/icons';
import { TabBar } from '@/components/TabBar';

let mockPath = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const onHold = jest.fn();
const navigateToTab = jest.fn();
const emitter = { emit: jest.fn(() => ({ defaultPrevented: false })) };
const bar = (waiting = 0) => (
  <TabBar
    state={{ index: 0, routes: ['index', 'decisiones', 'empresa'].map((name) => ({ key: `k-${name}`, name })) } as never}
    emitter={emitter as never}
    navigateToTab={navigateToTab}
    tabs={{
      index: { label: 'Equipo', icon: UsersThree },
      decisiones: { label: 'Decisiones', icon: SealCheck, waiting },
      empresa: { label: 'Empresa', icon: Buildings, onHold, holdLabel: 'Cambiar de espacio' },
    }}
  />
);

beforeEach(() => {
  jest.clearAllMocks();
  mockPath = '/';
});

it('shows icons without their names, which a screen reader still says', async () => {
  await render(bar());
  expect(screen.queryByText('Equipo')).toBeNull();
  expect(screen.getByRole('tab', { name: 'Equipo', selected: true })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('tab', { name: 'Empresa' }));
  expect(navigateToTab).toHaveBeenCalledWith('k-empresa');
});

it('a hold on the space opens the menu without going there', async () => {
  await render(bar());
  await fireEvent(screen.getByTestId('tab-empresa'), 'longPress');
  expect(onHold).toHaveBeenCalledTimes(1);
  expect(navigateToTab).not.toHaveBeenCalled();
});

it('marks what waits with a dot, and says how many', async () => {
  const { rerender } = await render(bar(3));
  expect(screen.getByTestId('tab-dot-decisiones')).toBeOnTheScreen();
  expect(screen.getByRole('tab', { name: 'Decisiones, 3 te esperan' })).toBeOnTheScreen();
  await rerender(bar(0));
  expect(screen.queryByTestId('tab-dot-decisiones')).toBeNull();
});

it('steps aside on a page open over Empresa', async () => {
  mockPath = '/empresa/cuenta';
  await render(bar());
  expect(screen.queryByTestId('tab-bar')).toBeNull();
});
