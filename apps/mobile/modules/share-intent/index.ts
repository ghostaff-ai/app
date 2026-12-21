import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

// What another app shared into Ghostaff on Android (share-sheet.md, Android): the
// photos, files, link or text of a «Compartir» that opened the app. The files are
// copied into the app's cache, so they outlive the sharing app's permission. Absent
// on iOS (its share extension sends on its own, targets/share) and on the web; an
// Android build without it fails here rather than ignore every share.

export interface SharedFile {
  /** A file:// address in the app's cache. */
  uri: string;
  mediaType: string;
  name: string;
  size: number;
}

export interface Shared {
  text: string;
  files: SharedFile[];
  /** Names of what could not be copied: too big, past the tenth, unreadable, or not another app's. */
  refused: string[];
}

type ShareIntent = {
  /** What the app was last shared, once: a second call gives null until something new is shared. */
  take(): Promise<Shared | null>;
  addListener(event: 'onShare', listener: () => void): { remove(): void };
};

export const shareIntent = Platform.OS === 'android' ? requireNativeModule<ShareIntent>('ShareIntent') : null;
