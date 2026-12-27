import { DARK, LIGHT } from '@/lib/palette';
import { DEFAULT_WALLPAPER, parseWallpaper, tonesOf, wallpaperName } from '@/lib/wallpapers';

it('starts everyone on the plain grey of the rest of the app', () => {
  expect(DEFAULT_WALLPAPER).toEqual({ drawing: 'liso', colour: 'gris' });
  expect(tonesOf('gris', 'light').ground).toBe(LIGHT.surface);
  expect(tonesOf('gris', 'dark').ground).toBe(DARK.surface);
});

it('says what one is in words', () => {
  expect(wallpaperName(DEFAULT_WALLPAPER)).toBe('Liso, gris');
  expect(wallpaperName({ ...DEFAULT_WALLPAPER, photo: { name: 'p.jpg', dim: 0 } })).toBe('Tu foto');
});

it('reads back what it kept, and nothing it can’t draw', () => {
  const photo = { drawing: 'ondas', colour: 'rosa', photo: { name: 'p.jpg', dim: 3 } } as const;
  expect(parseWallpaper(JSON.stringify(photo))).toEqual(photo);
  expect(parseWallpaper(JSON.stringify({ ...photo, photo: { name: 'p.jpg', dim: 9 } }))).toEqual({ drawing: 'ondas', colour: 'rosa' });
  for (const raw of [null, '', 'null', '{', '[]', JSON.stringify({ drawing: 'montes', colour: 'rosa' }), JSON.stringify({ drawing: 'liso' })]) expect(parseWallpaper(raw)).toBeNull();
});
