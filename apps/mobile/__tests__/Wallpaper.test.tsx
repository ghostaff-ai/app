import { render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';
import { Wallpaper } from '@/components/chat/Wallpaper';
import { LIGHT } from '@/lib/palette';

describe('Wallpaper', () => {
  it('fills the chat behind everything and takes no touches', async () => {
    await render(<Wallpaper />);
    expect(screen.getByTestId('chat-wallpaper').props.pointerEvents).toBe('none');
  });

  it('sizes the svg to the full area, not the 300x150 default', async () => {
    await render(<Wallpaper />);
    const svg = screen.getByTestId('chat-wallpaper');
    expect(svg.props.width).toBe('100%');
    expect(svg.props.height).toBe('100%');
  });

  it('goes from the deeper lavender at the top to the lightest at the bottom, where the last messages are', async () => {
    await render(<Wallpaper />);
    const [top, middle, bottom] = [LIGHT.chatTop, LIGHT.chat, LIGHT.chatBottom].map((colour) => Number(processColor(colour)) | 0);
    // How react-native-svg hands the stops to the phone: offset, colour, offset, colour…
    expect(JSON.stringify(screen.toJSON())).toContain(`"gradient":[0,${top},0.5,${middle},1,${bottom}]`);
  });
});
