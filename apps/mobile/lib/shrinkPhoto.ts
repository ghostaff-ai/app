import { ImageManipulator, type ImageResult, SaveFormat } from 'expo-image-manipulator';

/**
 * A photo as a JPEG in one render, shrunk as it is read to `longSide` px at most, a smaller one left at its size (on the
 * web a full-size render freezes the page). `base64` asks for its data as well as the file.
 */
export async function shrinkPhoto(uri: string, longSide: number, quality: number, { base64 = false } = {}): Promise<ImageResult> {
  const context = ImageManipulator.manipulate(uri, { maxWidth: longSide, maxHeight: longSide });
  try {
    const image = await context.renderAsync();
    try {
      return await image.saveAsync({ format: SaveFormat.JPEG, compress: quality, ...(base64 && { base64 }) });
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}
