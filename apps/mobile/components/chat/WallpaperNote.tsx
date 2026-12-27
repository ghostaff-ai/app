import type { ReactNode } from 'react';
import { View } from 'react-native';

/** Words written straight on a chat's wallpaper, such as an empty chat's: on a pill, so they read over any drawing or photo. */
export function WallpaperNote({ children }: { children: ReactNode }) {
  return <View className="mt-3 max-w-full items-center rounded-2xl bg-chip px-5 py-4">{children}</View>;
}
