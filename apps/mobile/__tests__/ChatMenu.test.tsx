import { fireEvent, render, screen } from '@testing-library/react-native';
import { ChatMenu } from '@/components/chat/ChatMenu';
import { Clock, MagnifyingGlass } from '@/components/icons';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

// The chat's three dots fold in what is done less often; picking one closes the menu and does it.

it('opens under its dots, and a pick closes it and runs', async () => {
  const search = jest.fn();
  const routines = jest.fn();
  await render(
    <ChatMenu
      items={[
        { key: 'search', title: 'Buscar en el chat', icon: MagnifyingGlass, onPress: search },
        { key: 'routines', title: 'Tareas programadas', subtitle: 'La próxima: mañana 9:00', icon: Clock, onPress: routines },
      ]}
    />,
  );
  expect(screen.queryByText('Tareas programadas')).toBeNull();
  await fireEvent.press(screen.getByTestId('chat-menu'));
  expect(await screen.findByText('La próxima: mañana 9:00')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('chat-menu-routines'));
  expect(routines).toHaveBeenCalledTimes(1);
  expect(search).not.toHaveBeenCalled();
  expect(screen.queryByText('Tareas programadas')).toBeNull();
});
