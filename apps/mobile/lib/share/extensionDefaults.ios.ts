import { ExtensionStorage } from '@bacons/apple-targets';

/** The App Group's defaults, which the share extension reads (share-sheet.md). */
export function writeShareDefaults(group: string, key: string, value: string | undefined): void {
  new ExtensionStorage(group).set(key, value);
}
