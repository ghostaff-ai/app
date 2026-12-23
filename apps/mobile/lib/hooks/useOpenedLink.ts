import * as Linking from 'expo-linking';
import { router, type Href } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { addressOf, linkOpened, linkVersion, nextLink, restoreLink, type Stage, subscribeToLink } from '../openedLink';

const heard = (url: string | null) => {
  if (!url) return;
  const web = Platform.OS === 'web' ? { origin: window.location.origin, base: process.env.EXPO_BASE_URL ?? '' } : null;
  const address = addressOf(url, web);
  if (address) linkOpened(address);
};

/** Notes the address the app is opened at and, on a phone, each link that arrives while it is open. Mounted once, before any guard. */
export function useNoteLinks(): void {
  useEffect(() => {
    restoreLink();
    heard(Platform.OS === 'web' ? window.location.href : Linking.getLinkingURL());
    // On the web a link is a page load.
    if (Platform.OS === 'web') return;
    const sub = Linking.addEventListener('url', (e) => heard(e.url));
    return () => sub.remove();
  }, []);
}

/** Holds the link someone opened while a step stops them, and opens it once `stage` lets them. No stage: whether they are signed in isn't known. */
export function useHeldLink(stage: Stage | null, person: string | null): void {
  const version = useSyncExternalStore(subscribeToLink, linkVersion, linkVersion);
  useEffect(() => {
    if (!stage) return;
    const path = nextLink(stage, person);
    if (path) router.push(path as Href);
  }, [stage, person, version]);
}
