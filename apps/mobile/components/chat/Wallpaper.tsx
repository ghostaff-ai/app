import { useId, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Pattern, Rect, Stop } from 'react-native-svg';
import { useScheme } from '@/lib/theme';
import { DIMS, type Drawing, tonesOf, type Wallpaper as Chosen } from '@/lib/wallpapers';
import { photoUri, useWallpaper } from '@/lib/wallpaperStore';

/** A chat's backdrop: the one chosen for it, or for every chat (wallpaperStore.ts). It stays still while the list scrolls. */
export function Wallpaper({ chat }: { chat?: string }) {
  return <WallpaperPicture wallpaper={useWallpaper(chat).wallpaper} testID="chat-wallpaper" />;
}

/** A wallpaper filling what it is in, behind everything and out of reach of touches. `scale` shrinks its drawing, for a sample. */
export function WallpaperPicture({ wallpaper, scale = 1, testID }: { wallpaper: Chosen; scale?: number; testID?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const { photo } = wallpaper;
  const uri = photo ? photoUri(photo.name) : null;
  return (
    <View testID={testID} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.clipped]}>
      {photo && uri && uri !== broken ? (
        <>
          <Image testID="wallpaper-photo" source={{ uri }} resizeMode="cover" fadeDuration={0} onError={() => setBroken(uri)} style={StyleSheet.absoluteFill} />
          <View testID="wallpaper-dim" style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: DIMS[photo.dim]?.opacity ?? 0 }]} />
        </>
      ) : (
        // A photo whose file is gone: everyone's default, as if none had been chosen.
        <Drawn drawing={photo ? 'liso' : wallpaper.drawing} colour={photo ? 'gris' : wallpaper.colour} scale={scale} />
      )}
    </View>
  );
}

function Drawn({ drawing, colour, scale }: Pick<Chosen, 'drawing' | 'colour'> & { scale: number }) {
  const { ground, stroke, gradient } = tonesOf(colour, useScheme());
  // Per instance: on web, background screens stay mounted and a shared id could resolve to one that is hidden.
  const id = `wallpaper-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const tile = TILES[drawing];
  return (
    <Svg width="100%" height="100%" pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Defs>
        {drawing === 'degradado' ? (
          <LinearGradient id={id} x1="0" y1="0" x2="0.25" y2="1">
            <Stop offset="0" stopColor={gradient[0]} />
            <Stop offset="0.5" stopColor={gradient[1]} />
            <Stop offset="1" stopColor={gradient[2]} />
          </LinearGradient>
        ) : null}
        {tile ? (
          <Pattern id={id} width={tile.width} height={tile.height} patternUnits="userSpaceOnUse" patternTransform={`scale(${scale})`}>
            <G fill="none" stroke={stroke} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
              {tile.lines.map((d) => (
                <Path key={d} d={d} />
              ))}
              {tile.tilted ? <Path d={tile.tilted.d} transform={tile.tilted.by} /> : null}
              {tile.dots.map(([x, y, r]) => (
                <Circle key={`${x},${y}`} cx={x} cy={y} r={r} />
              ))}
            </G>
          </Pattern>
        ) : null}
      </Defs>
      <Rect width="100%" height="100%" fill={ground} />
      {tile || drawing === 'degradado' ? <Rect width="100%" height="100%" fill={`url(#${id})`} /> : null}
    </Svg>
  );
}

interface Tile {
  width: number;
  height: number;
  lines: readonly string[];
  /** One more line, turned. */
  tilted?: { d: string; by: string };
  dots: ReadonlyArray<readonly [x: number, y: number, r: number]>;
}

/** What each drawing repeats; the plain one and the gradient repeat nothing. */
const TILES: Partial<Record<Drawing, Tile>> = {
  fantasmas: {
    width: 150,
    height: 150,
    lines: [
      'M20 44V30a11 11 0 0 1 22 0v14l-3.7-3.2-3.6 3.2-3.7-3.2-3.7 3.2-3.6-3.2z',
      'M104 20l2 5 5 2-5 2-2 5-2-5-5-2 5-2z',
      'M30 112l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z',
      'M58 128c4-6 10-6 14 0',
      'M128 58h10M133 53v10',
    ],
    tilted: { d: 'M98 102V90a9 9 0 0 1 18 0v12l-3-2.6-3 2.6-3-2.6-3 2.6-3-2.6z', by: 'rotate(14 107 96)' },
    dots: [
      [27, 30, 1.6],
      [35, 30, 1.6],
      [76, 60, 5],
    ],
  },
  ondas: {
    width: 80,
    height: 28,
    lines: ['M-20 14C-10 2 10 2 20 14S50 26 60 14S90 2 100 14'],
    dots: [],
  },
  estrellas: {
    width: 170,
    height: 170,
    lines: [
      'M28 34L58 22L82 46L118 36',
      'M96 118L122 104L146 126',
      'M44 96l2.4 6.6 6.6 2.4-6.6 2.4-2.4 6.6-2.4-6.6-6.6-2.4 6.6-2.4z',
      'M144 62l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z',
      'M74 146a9 9 0 1 1-10-13a7.5 7.5 0 0 0 10 13z',
    ],
    dots: [
      [28, 34, 2],
      [58, 22, 2],
      [82, 46, 2],
      [118, 36, 2],
      [96, 118, 2],
      [122, 104, 2],
      [146, 126, 2],
      [16, 140, 1],
      [104, 76, 1],
      [18, 70, 1],
    ],
  },
};

const styles = StyleSheet.create({ clipped: { overflow: 'hidden' } });
