import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsDesktop } from '@/lib/layout';

/** The room above a card in focus opened on a screen of its own, with no header: the status bar's. */
export function useFocusTop(): number {
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  return desktop || Platform.OS === 'web' ? 16 : insets.top;
}
