// Turns GWP-ASan off for the app on Android. Android 14 and later sample a share of
// app launches with it, and when it records a backtrace while Hermes runs on a stack
// of its own it walks off that stack and the app dies at launch: SIGSEGV in
// android_unsafe_frame_pointer_chase, under gwp_asan::GuardedPoolAllocator::deallocate,
// from libhermesvm.so (docs/incidents/2026-11-30-android-launch-crash.md).
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

/** The manifest with `android:gwpAsanMode="never"` on its application. */
function turnOffGwpAsan(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.$['android:gwpAsanMode'] = 'never';
  return manifest;
}

const withGwpAsanOff = (config) =>
  withAndroidManifest(config, (c) => {
    c.modResults = turnOffGwpAsan(c.modResults);
    return c;
  });

module.exports = withGwpAsanOff;
module.exports.turnOffGwpAsan = turnOffGwpAsan;
