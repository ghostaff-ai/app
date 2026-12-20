import { cssInterop } from 'nativewind';
import type { ScrollViewProps } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

// The keyboard-aware twin of ScrollView takes the same classes ScrollView does.
cssInterop(KeyboardAwareScrollView, { className: 'style', contentContainerClassName: 'contentContainerStyle' });

/**
 * Room kept between the keyboard and the field being typed in: enough for the
 * button that usually follows it (a Field's mt-5 and a Button), so «Seguir» or
 * «Conectar» stays in sight while typing.
 */
const ROOM_BELOW_FIELD = 88;

/**
 * A page that scrolls and has fields in it. When the keyboard opens, the field
 * being typed in, and the button under it, scroll into sight above the keyboard
 * (react-native-keyboard-controller, as KeyboardForm in lib/keyboard does for
 * pages with pinned buttons). A plain ScrollView leaves them under the keyboard.
 * The web's twin, KeyboardScroll.tsx, is a plain ScrollView.
 */
export function KeyboardScroll({ keyboardShouldPersistTaps = 'handled', ...props }: ScrollViewProps) {
  return <KeyboardAwareScrollView bottomOffset={ROOM_BELOW_FIELD} keyboardShouldPersistTaps={keyboardShouldPersistTaps} {...props} />;
}
