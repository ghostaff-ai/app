import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Platform, Pressable, Text } from 'react-native';
import { ListRow } from '@/components/ui';

// A row with buttons of its own (Conexiones' move up and down): on the web a
// button inside a button is invalid HTML and the keyboard can't reach the inner one.

describe('ListRow with controls', () => {
  const realOS = Platform.OS;
  afterEach(() => {
    Platform.OS = realOS;
  });

  it('on the web keeps its controls beside its press, not inside it, and each does its own thing', async () => {
    Platform.OS = 'web';
    const open = jest.fn();
    const up = jest.fn();
    await render(
      <ListRow
        testID="row"
        title="1. Claude"
        onPress={open}
        controls={
          <Pressable accessibilityRole="button" accessibilityLabel="Subir Claude" onPress={up}>
            <Text>↑</Text>
          </Pressable>
        }
      />,
    );
    const row = screen.getByTestId('row');
    expect(within(row).queryByLabelText('Subir Claude')).toBeNull();
    expect(row.props.accessibilityLabel).toBe('1. Claude');

    await fireEvent.press(screen.getByLabelText('Subir Claude'));
    expect(up).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();

    await fireEvent.press(row);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('on a phone nests them in the row as before, and each still does its own thing', async () => {
    const open = jest.fn();
    const up = jest.fn();
    await render(
      <ListRow
        testID="row"
        title="1. Claude"
        onPress={open}
        controls={
          <Pressable accessibilityRole="button" accessibilityLabel="Subir Claude" onPress={up}>
            <Text>↑</Text>
          </Pressable>
        }
      />,
    );
    expect(within(screen.getByTestId('row')).getByLabelText('Subir Claude')).toBeOnTheScreen();
    await fireEvent.press(screen.getByLabelText('Subir Claude'));
    expect(up).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  it('without controls, the press still holds everything it shows', async () => {
    await render(<ListRow testID="row" title="Conexiones" value="2" onPress={() => {}} />);
    expect(within(screen.getByTestId('row')).getByText('Conexiones')).toBeOnTheScreen();
  });
});
