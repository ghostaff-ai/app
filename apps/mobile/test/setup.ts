/// <reference types="jest" />
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
// The keyboard follower's native side doesn't exist under Jest; the library ships its own stand-in.
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
// Nor does the safe area's: no insets, unless a test gives its own.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
// expo-audio's native side doesn't exist under Jest either: a player that plays
// nothing, for screens that draw a voice note. Tests that drive the recorder or
// the player mock it themselves.
jest.mock('expo-audio', () => {
  const player = { replace: () => {}, play: () => {}, pause: () => {}, seekTo: async () => {}, setActiveForLockScreen: () => {} };
  return {
    useAudioPlayer: () => player,
    useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0, didJustFinish: false }),
    useAudioRecorder: () => ({}),
    setAudioModeAsync: async () => {},
    requestRecordingPermissionsAsync: async () => ({ granted: false }),
    IOSOutputFormat: { MPEG4AAC: 'aac ' },
    AudioQuality: { MEDIUM: 64 },
  };
});
// Nor do the video player's and the web view's (components/card): stand-ins a test can find and drive.
jest.mock('expo-video', () => require('./mediaPlayers').video);
jest.mock('react-native-webview', () => require('./mediaPlayers').webview);
// Nor does expo-keep-awake's: the voice-note tests spy on these to see the screen held on while recording.
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => {}),
  deactivateKeepAwake: jest.fn(async () => {}),
}));
