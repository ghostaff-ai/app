import { requireOptionalNativeModule } from 'expo';

// What another app shared into Ghostaff on Android (share-sheet.md, Android): the
// photos, files, link or text of a «Compartir» that opened the app. The files are
// copied into the app's cache, so they outlive the sharing app's permission. Absent
// on iOS (its share extension sends on its own, targets/share), on the web, and in
// builds made before it.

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
}

type ShareIntent = {
  /** What the app was last shared, once: a second call gives null until something new is shared. */
  take(): Promise<Shared | null>;
  addListener(event: 'onShare', listener: () => void): { remove(): void };
};

export const shareIntent = requireOptionalNativeModule<ShareIntent>('ShareIntent');
