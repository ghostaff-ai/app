import { ScrollView, type ScrollViewProps } from 'react-native';

// The web's twin of KeyboardScroll.native.tsx: no on-screen keyboard to make room for.

export function KeyboardScroll({ keyboardShouldPersistTaps = 'handled', ...props }: ScrollViewProps) {
  return <ScrollView keyboardShouldPersistTaps={keyboardShouldPersistTaps} {...props} />;
}
