import type { ReactNode } from 'react';
import { View } from 'react-native';

/**
 * What sits under a chat's messages (its error, its bars, the composer), floating over the end of the list so the
 * messages scroll on behind it (Álvaro, 2026-12-18). It says how tall it is, for the list to leave that much room
 * after the newest message (ChatList's `bottomInset`). Taps between its pieces reach the messages behind.
 */
export function ChatDock({ children, onHeight }: { children: ReactNode; onHeight: (height: number) => void }) {
  return (
    <View testID="chat-dock" pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} onLayout={(e) => onHeight(Math.round(e.nativeEvent.layout.height))}>
      {children}
    </View>
  );
}
