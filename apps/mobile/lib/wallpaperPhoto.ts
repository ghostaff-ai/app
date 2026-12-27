import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import type { Bytes } from './deviceFiles';
import { shrinkPhoto } from './shrinkPhoto';

/** Enough for the tallest phones; a computer's window stretches it a little, under the bubbles. */
const LONG_SIDE = 2048;

/** A photo from the library for a wallpaper, shrunk to a JPEG; null when the person closed the picker. The picker needs no permission. */
export async function pickWallpaperPhoto(): Promise<Bytes | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const asset = res.canceled ? null : res.assets[0];
  if (!asset) return null;
  const { uri } = await shrinkPhoto(asset.uri, LONG_SIDE, 0.8);
  return { data: await (await fetch(uri)).blob(), ...(Platform.OS === 'web' ? {} : { file: uri }) };
}
