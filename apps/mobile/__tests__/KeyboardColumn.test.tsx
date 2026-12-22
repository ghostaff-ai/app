import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { KeyboardColumn } from '@/lib/keyboard';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));

const offset = () => screen.getByTestId('keyboard-column').props.keyboardVerticalOffset;

describe('KeyboardColumn', () => {
  it('leaves no home-indicator gap between the chat box and the open keyboard', async () => {
    await render(
      <KeyboardColumn offset={100} padsSafeArea>
        <Text>Mensaje</Text>
      </KeyboardColumn>,
    );
    expect(offset()).toBe(100 - 34);
  });

  it('rises the whole keyboard when its content already ends above the safe area', async () => {
    await render(
      <KeyboardColumn offset={100}>
        <Text>Continuar</Text>
      </KeyboardColumn>,
    );
    expect(offset()).toBe(100);
  });
});
