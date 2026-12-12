import { View } from 'react-native';

// Stand-ins for the video player's and the web view's native sides, which don't exist under Jest (setup.ts).

const player = { play: jest.fn(), pause: jest.fn(), addListener: jest.fn(() => ({ remove: () => {} })) };

export const video = {
  useVideoPlayer: jest.fn(() => player),
  VideoView: (p: object) => <View testID="video" {...p} />,
};

export const webview = { WebView: (p: object) => <View testID="webview" {...p} /> };
