import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text, type ViewProps } from 'react-native';
import { KeyboardFloat } from '@/lib/keyboard';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }) }));

// The page under a floating footer: a decision's answers, a tray's buttons.

const page = (shrunk: boolean) => (
  <KeyboardFloat shrunk={shrunk} footer={<Text>Botones</Text>}>
    <Text>Página</Text>
  </KeyboardFloat>
);
/** The view around the footer that measures it. */
function footerBox() {
  let node = screen.getByText('Botones').parent;
  while (node && !node.props.onLayout) node = node.parent;
  return node!;
}
const room = () => StyleSheet.flatten((screen.getByTestId('focus-scroll').props as { contentContainerStyle: ViewProps['style'] }).contentContainerStyle)?.paddingBottom;
const laidOut = (height: number) => act(async () => void fireEvent(footerBox(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } }));

describe('KeyboardFloat', () => {
  it('leaves the page the footer’s height at its end', async () => {
    await render(page(false));
    await laidOut(300);
    expect(room()).toBe(300);
  });

  it('keeps that room while the footer is shrunk, so the page doesn’t move under the reader', async () => {
    const { rerender } = await render(page(false));
    await laidOut(300);
    await rerender(page(true));
    await laidOut(180);
    expect(room()).toBe(300);
    await rerender(page(false));
    await laidOut(240);
    expect(room()).toBe(240);
  });

  it('gives the page more room when the folded footer grows taller, so its end can still be read', async () => {
    const { rerender } = await render(page(false));
    await laidOut(300);
    await rerender(page(true));
    await laidOut(380);
    expect(room()).toBe(380);
  });
});
