import { ImageManipulator } from 'expo-image-manipulator';
import { PHOTO_LONG_SIDE, PHOTO_QUALITY, readyPhoto } from '@/lib/attach';

// A photo is shrunk as it is read, in one render: drawing it whole first froze the web for half a
// second a photo. The library lets go of its pixels only once the file is written.

jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: jest.fn() }, SaveFormat: { JPEG: 'jpeg' } }));

/** The library handing back a 4032 × 3024 photo; `save` is what writing it does. */
function library(save: () => Promise<{ uri: string; width: number; height: number }>) {
  const steps: string[] = [];
  const image = {
    width: 4032,
    height: 3024,
    saveAsync: jest.fn(async () => {
      try {
        return await save();
      } finally {
        steps.push('saved');
      }
    }),
    release: () => steps.push('image released'),
  };
  const context = {
    resize: jest.fn(),
    renderAsync: jest.fn(async () => image),
    release: () => steps.push('context released'),
  };
  jest.mocked(ImageManipulator.manipulate).mockReturnValue(context as never);
  return { context, image, steps };
}

beforeEach(() => {
  jest.mocked(ImageManipulator.manipulate).mockReset();
  global.fetch = jest.fn(async () => ({ blob: async () => new Blob(['jpg']) })) as never;
});

it('shrinks a photo in one render, and gives the size of what was saved', async () => {
  const { context, image } = library(async () => ({ uri: 'file:///saved.jpg', width: 2048, height: 1536 }));
  const ready = await readyPhoto('file:///big.jpg', 0);

  expect(jest.mocked(ImageManipulator.manipulate).mock.calls).toEqual([['file:///big.jpg', { maxWidth: PHOTO_LONG_SIDE, maxHeight: PHOTO_LONG_SIDE }]]);
  expect(context.renderAsync).toHaveBeenCalledTimes(1);
  expect(context.resize).not.toHaveBeenCalled();
  expect(image.saveAsync).toHaveBeenCalledWith({ format: 'jpeg', compress: PHOTO_QUALITY });
  expect(ready).toMatchObject({ mediaType: 'image/jpeg', uri: 'file:///saved.jpg', width: 2048, height: 1536 });
});

it('lets go of the photo once it is saved, not before', async () => {
  const { steps } = library(async () => ({ uri: 'file:///saved.jpg', width: 2048, height: 1536 }));
  await readyPhoto('file:///big.jpg', 0);
  expect(steps[0]).toBe('saved');
  expect(steps.slice(1).sort()).toEqual(['context released', 'image released']);
});

it('lets go of the photo when it could not be saved, and says so', async () => {
  const { steps } = library(async () => {
    throw new Error('no space left');
  });
  await expect(readyPhoto('file:///big.jpg', 0)).rejects.toThrow('no space left');
  expect(steps.slice(1).sort()).toEqual(['context released', 'image released']);
});

it('lets go of the photo when it could not be read, and says so', async () => {
  const { context, steps } = library(async () => ({ uri: '', width: 0, height: 0 }));
  context.renderAsync.mockRejectedValue(new Error('not an image'));
  await expect(readyPhoto('file:///broken.jpg', 0)).rejects.toThrow('not an image');
  expect(steps).toEqual(['context released']);
});
