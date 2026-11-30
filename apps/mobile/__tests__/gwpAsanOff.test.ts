import { turnOffGwpAsan } from '../plugins/gwpAsanOff';

// Android 14+ samples a share of app launches with GWP-ASan, and when it records a
// backtrace on a Hermes stack it walks off that stack and kills the app at launch
// (SIGSEGV in android_unsafe_frame_pointer_chase, docs/incidents/2026-11-30-android-launch-crash.md).
describe('the Android manifest turns GWP-ASan off', () => {
  const manifest = () => ({ manifest: { $: {}, application: [{ $: { 'android:name': '.MainApplication' } }] } });

  it('sets gwpAsanMode never on the application', () => {
    const out = turnOffGwpAsan(manifest() as never);
    expect(out.manifest.application?.[0]?.$).toMatchObject({ 'android:name': '.MainApplication', 'android:gwpAsanMode': 'never' });
  });

  it('is registered in the app config', () => {
    const { default: config } = require('../app.config') as { default: { plugins: unknown[] } };
    expect(config.plugins).toContain('./plugins/gwpAsanOff');
  });
});
