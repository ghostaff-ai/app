import { act, fireEvent, render, screen } from '@testing-library/react-native';
import Fondo from '@/app/(app)/fondo';
import type { Wallpaper } from '@/lib/wallpapers';

// Choosing a chat's background: a tap applies at once, a photo says so when it can't be kept, and one chat can go back
// to the general one.

let mockParams: { chat?: string } = {};
let mockChosen: { wallpaper: Wallpaper; own: boolean };
const mockSet = jest.fn(async (..._: unknown[]) => {});
const mockSetPhoto = jest.fn(async (..._: unknown[]) => {});
const mockPick = jest.fn(async (): Promise<unknown> => null);
const mockUse = jest.fn((_chat: string) => mockChosen);
jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() }, Stack: { Screen: ({ options }: { options: { title: string } }) => require('react').createElement(require('react-native').Text, null, options.title) }, useLocalSearchParams: () => mockParams }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'o1' } }) }));
jest.mock('@/lib/wallpaperPhoto', () => ({ pickWallpaperPhoto: () => mockPick() }));
jest.mock('@/lib/wallpaperStore', () => ({
  EVERY_CHAT: 'all',
  generalChat: (o: string) => `general:${o}`,
  photoUri: (n: string) => `file:///${n}`,
  setWallpaper: (...a: unknown[]) => mockSet(...a),
  setWallpaperPhoto: (...a: unknown[]) => mockSetPhoto(...a),
  useWallpaper: (chat: string) => mockUse(chat),
}));

const waves: Wallpaper = { drawing: 'ondas', colour: 'azul' };
const press = (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id)));

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockChosen = { wallpaper: waves, own: true };
});

it('changes every chat’s, keeping the colour with a new drawing and the drawing with a new colour', async () => {
  await render(<Fondo />);
  expect(screen.getByText('Fondo de los chats')).toBeOnTheScreen();
  expect(screen.getByTestId('drawing-ondas').props.accessibilityState).toEqual({ checked: true });
  await press('drawing-estrellas');
  expect(mockSet).toHaveBeenLastCalledWith('all', { drawing: 'estrellas', colour: 'azul' });
  await press('colour-rosa');
  expect(mockSet).toHaveBeenLastCalledWith('all', { drawing: 'ondas', colour: 'rosa' });
  expect(screen.queryByTestId('wallpaper-use-general')).toBeNull();
  expect(screen.queryByTestId('dim-0')).toBeNull();
});

it.each([['general', 'general:o1'], ['a1', 'a1']])('changes one chat’s (%s) and gives it back the general one', async (chat, slot) => {
  mockParams = { chat };
  const { rerender } = await render(<Fondo />);
  expect(screen.getByText('Fondo de este chat')).toBeOnTheScreen();
  expect(mockUse).toHaveBeenCalledWith(slot);
  await press('wallpaper-use-general');
  expect(mockSet).toHaveBeenLastCalledWith(slot, null);
  mockChosen = { wallpaper: waves, own: false };
  await rerender(<Fondo />);
  expect(screen.queryByTestId('wallpaper-use-general')).toBeNull();
});

it('dims a photo by steps, and a drawing takes its place', async () => {
  const photo = { name: 'p.jpg', dim: 1 };
  mockChosen = { wallpaper: { ...waves, photo }, own: true };
  await render(<Fondo />);
  expect(screen.getByTestId('drawing-ondas').props.accessibilityState).toEqual({ checked: false });
  await press('dim-3');
  expect(mockSet).toHaveBeenLastCalledWith('all', { ...waves, photo: { ...photo, dim: 3 } });
  await press('drawing-ondas');
  expect(mockSet).toHaveBeenLastCalledWith('all', waves);
});

it('puts the photo picked, does nothing when the picker is closed, and says when it can’t be kept', async () => {
  await render(<Fondo />);
  await press('wallpaper-photo-pick');
  expect(mockSetPhoto).not.toHaveBeenCalled();
  mockPick.mockResolvedValue({ data: 'bytes' });
  await press('wallpaper-photo-pick');
  expect(mockSetPhoto).toHaveBeenCalledWith('all', { data: 'bytes' });
  mockSetPhoto.mockRejectedValueOnce(new Error('disk full'));
  await press('wallpaper-photo-pick');
  expect(screen.getByText('No se ha podido guardar la foto. Sigue el fondo de antes.')).toBeOnTheScreen();
});
