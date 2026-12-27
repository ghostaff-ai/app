import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';
import { Wallpaper, WallpaperPicture } from '@/components/chat/Wallpaper';
import { DRAWINGS, tonesOf } from '@/lib/wallpapers';

const mockUri = jest.fn((name: string): string | null => `file:///${name}`);
const mockUse = jest.fn((_chat?: string) => ({ wallpaper: { drawing: 'liso', colour: 'gris' }, own: false }));
jest.mock('@/lib/wallpaperStore', () => ({ photoUri: (n: string) => mockUri(n), useWallpaper: (chat?: string) => mockUse(chat) }));

const hidden = { includeHiddenElements: true };
const drawn = () => JSON.stringify(screen.toJSON());
// react-native-svg hands a fill to the phone unsigned, and a gradient's stops signed.
const flat = (hex: string) => String(Number(processColor(hex)) >>> 0);
const stop = (hex: string) => Number(processColor(hex)) | 0;

it('is the chat’s own, behind everything, and takes no touches', async () => {
  await render(<Wallpaper chat="a1" />);
  expect(mockUse).toHaveBeenCalledWith('a1');
  expect(screen.getByTestId('chat-wallpaper', hidden).props.pointerEvents).toBe('none');
});

it.each(DRAWINGS.map((d) => d.id))('draws %s in the colour chosen', async (drawing) => {
  await render(<WallpaperPicture wallpaper={{ drawing, colour: 'azul' }} />);
  const { ground, stroke, gradient } = tonesOf('azul', 'light');
  expect(drawn()).toContain(flat(ground));
  if (drawing === 'degradado') expect(drawn()).toContain(`"gradient":[0,${stop(gradient[0])},0.5,${stop(gradient[1])},1,${stop(gradient[2])}]`);
  else expect(drawn().includes(flat(stroke))).toBe(drawing !== 'liso');
});

it('shows the photo with its dimming over it', async () => {
  await render(<WallpaperPicture wallpaper={{ drawing: 'ondas', colour: 'azul', photo: { name: 'p.jpg', dim: 2 } }} />);
  expect(screen.getByTestId('wallpaper-photo', hidden).props.source).toEqual({ uri: 'file:///p.jpg' });
  expect(screen.getByTestId('wallpaper-dim', hidden)).toHaveStyle({ opacity: 0.4 });
});

it('shows the default, not a hole, when the photo’s file is gone', async () => {
  const wallpaper = { drawing: 'ondas', colour: 'azul', photo: { name: 'p.jpg', dim: 2 } } as const;
  await render(<WallpaperPicture wallpaper={wallpaper} />);
  await act(async () => void fireEvent(screen.getByTestId('wallpaper-photo', hidden), 'error'));
  expect(screen.queryByTestId('wallpaper-photo', hidden)).toBeNull();
  expect(drawn()).toContain(flat(tonesOf('gris', 'light').ground));
  mockUri.mockReturnValueOnce(null);
  await render(<WallpaperPicture wallpaper={wallpaper} />);
  expect(screen.queryByTestId('wallpaper-photo', hidden)).toBeNull();
});
