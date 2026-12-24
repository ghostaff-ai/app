import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// NativeWind turns rem into points when it builds the phone's styles; the browser's own rem is 16.
// Read as text, as appBoundary.test reads the app's files: loading the config would load Expo's
// build setup, which reaches for its runtime after the test is over.
describe('metro config', () => {
  it('builds a rem of 16 points on a phone, as on the web, so h-11 is a 44-point tap target', () => {
    const config = readFileSync(join(__dirname, '..', 'metro.config.js'), 'utf8');
    expect(config).toMatch(/withNativeWind\(config, \{[^}]*\binlineRem: 16\b[^}]*\}\)/);
  });

  // The rest of a web build's shape is finishWebBuild.test's.
  it('numbers the modules by their path only in the web build with an address of its own', () => {
    const config = readFileSync(join(__dirname, '..', 'metro.config.js'), 'utf8');
    expect(config.match(/.*createModuleIdFactory.*/g)).toEqual(['if (process.env.WEB_BASE_URL) config.serializer.createModuleIdFactory = moduleIdFactory(workspaceRoot);']);
  });
});
