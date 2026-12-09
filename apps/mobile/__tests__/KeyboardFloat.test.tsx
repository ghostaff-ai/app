import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { KeyboardFloat } from '@/lib/keyboard';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }) }));

// The decision in focus floats its buttons over the page with no band behind them, so the page
// reads around them (empresa-equipo-decision.md, decision 6; Álvaro, 2026-12-09).

/** Every background painted behind the text, up to the screen's root. */
function backdropsOf(text: string) {
  const colours: unknown[] = [];
  for (let node = screen.getByText(text).parent; node; node = node.parent) {
    const colour = StyleSheet.flatten(node.props.style)?.backgroundColor;
    if (colour) colours.push(colour);
  }
  return colours;
}

describe('KeyboardFloat', () => {
  it('paints a backdrop behind the footer by default', async () => {
    await render(
      <KeyboardFloat footer={<Text>Botones</Text>}>
        <Text>Página</Text>
      </KeyboardFloat>,
    );
    expect(backdropsOf('Botones')).not.toEqual([]);
  });

  it('leaves the page visible behind the footer when clear', async () => {
    await render(
      <KeyboardFloat clear footer={<Text>Botones</Text>}>
        <Text>Página</Text>
      </KeyboardFloat>,
    );
    expect(backdropsOf('Botones')).toEqual([]);
  });
});
