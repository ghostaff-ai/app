import type { ReactNode } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { colorVars, DARK, PaletteOverride } from '@/lib/theme';

/**
 * Draws its children in the dark palette whatever the phone's setting (empresa-equipo-decision.md,
 * decision 6: the decision in focus). Both the Tailwind classes, through the colour variables, and
 * `usePalette()` read it.
 */
export function FocusTheme({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <PaletteOverride.Provider value={DARK}>
      <View style={[{ flex: 1, backgroundColor: DARK.surface }, colorVars(DARK), style]}>{children}</View>
    </PaletteOverride.Provider>
  );
}
