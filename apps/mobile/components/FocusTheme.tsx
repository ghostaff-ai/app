import type { ReactNode } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { colorVars, DARK, type Palette, PaletteOverride } from '@/lib/theme';

/**
 * Draws its children in one palette, on its ground: a decision's card and a tray's in the colour of what it asks
 * (decision/look.ts), the player in the dark one whatever the phone's setting. Both the
 * Tailwind classes, through the colour variables, and `usePalette()` read it.
 */
export function FocusTheme({ children, palette = DARK, style }: { children: ReactNode; palette?: Palette; style?: StyleProp<ViewStyle> }) {
  return (
    <PaletteOverride.Provider value={palette}>
      <View style={[{ flex: 1, backgroundColor: palette.surface }, colorVars(palette), style]}>{children}</View>
    </PaletteOverride.Provider>
  );
}
