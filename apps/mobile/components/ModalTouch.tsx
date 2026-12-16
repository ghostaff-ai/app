import type { ReactNode } from 'react';
import { View } from 'react-native';
import { claimTouch } from '@/lib/mediaTouch';

/**
 * The root of a modal opened from a chat. React tells what is behind a modal about its touches too, so without this
 * a finger dragged across a photo or a sheet would swap the agent's chat and widgets underneath (SwapPanes).
 */
export function ModalTouch({ children }: { children: ReactNode }) {
  return (
    <View className="flex-1" onStartShouldSetResponderCapture={claimTouch}>
      {children}
    </View>
  );
}
