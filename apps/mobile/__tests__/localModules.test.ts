// A local native module (modules/*) builds on Android only with a build.gradle of its own: without
// one, Expo's autolinking leaves it out of the app without a word, and its JS finds no module.
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const MODULES = join(__dirname, '..', 'modules');

it('every local module that names Android has a build.gradle', () => {
  const missing = readdirSync(MODULES).filter((name) => {
    const config = JSON.parse(readFileSync(join(MODULES, name, 'expo-module.config.json'), 'utf8')) as { platforms: string[] };
    return config.platforms.includes('android') && !existsSync(join(MODULES, name, 'android', 'build.gradle'));
  });
  expect(missing).toEqual([]);
});
