/** @jest-environment node */
// NativeWind turns rem into points when it builds the phone's styles; the browser's own rem is 16.
jest.mock('nativewind/metro', () => ({ withNativeWind: (_config: unknown, options: unknown) => options }));
// Expo's own config loads its runtime, which reaches for globals after the test is over.
jest.mock('expo/metro-config', () => ({ getDefaultConfig: () => ({ resolver: { assetExts: [] } }) }));

describe('metro config', () => {
  it('builds a rem of 16 points on a phone, as on the web, so h-11 is a 44-point tap target', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const options = require('../metro.config.js') as { inlineRem?: number };
    expect(options.inlineRem).toBe(16);
  });
});
