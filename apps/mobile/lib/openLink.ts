import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

/** A page outside the app: over it on a phone, in another tab on the web. */
export const openLink = (url: string) => (Platform.OS === 'web' ? void window.open(url, '_blank', 'noopener') : void WebBrowser.openBrowserAsync(url));
