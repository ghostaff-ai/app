import { newerAppBuild } from '@ghostaff/shared/services';
import * as Updates from 'expo-updates';
import { AppState, Linking, Platform } from 'react-native';
import { isE2E } from './env';
import { player } from './player';
import { supabase } from './supabase';

// Everyone on the latest version, by force (docs/decisions/forced-updates.md). Two kinds of new version: one that comes
// over the air, which the app brings by itself and starts again on, and a native build, which a person has to install.
// Both are looked for when the app opens and each time it comes back.
//
// Starting again loses what is only on screen, so it waits for a moment with nothing to lose: the app just opened and
// not touched yet, or back after a while away. Never over a voice note or an audio playing, nor when the person came
// for something (a tapped push, a link), which would be lost with it.

/** Between two looks. */
const LOOK_EVERY_MS = 60_000;
/** After opening, how long an untouched app may start again. */
export const JUST_OPENED_MS = 10_000;
/** Away this long, the screen left behind is no longer in the middle of something (a photo being picked, a sign-in). */
export const AWAY_MS = 5 * 60_000;
/** On coming back, what the push or the link they came by takes to be heard. */
const ARRIVING_MS = 700;

const works = Platform.OS !== 'web' && !__DEV__ && !isE2E && Updates.isEnabled;

let holds = 0;
let touched = false;
let cameAt = -Infinity;

/** No starting again until the returned function is called. */
export function holdUpdates(): () => void {
  let held = true;
  holds++;
  return () => {
    if (held) holds--;
    held = false;
  };
}

/** The person came for something: a push they tapped, a link. */
export function cameForSomething(): void {
  cameAt = Date.now();
}

/** The person has begun to use the app since it opened. */
export function appTouched(): void {
  touched = true;
}

/** Follows both kinds; `onOld` gets where to install the newest build, or null while this one is it. Returns how to stop. */
export function followUpdates(onOld: (link: string | null) => void, on: boolean = works): () => void {
  if (!on) return () => {};
  const openedAt = Date.now();
  let lookedAt = -Infinity;
  let leftAt: number | null = null;
  let ready = false;
  let stopped = false;
  let arriving: ReturnType<typeof setTimeout> | undefined;

  const startAgain = () => {
    if (stopped || !ready || holds > 0 || player.playing()) return;
    ready = false;
    Updates.reloadAsync().catch((e: unknown) => console.warn('[updates] could not start again', e));
  };
  const justOpened = () => !touched && cameAt < openedAt - ARRIVING_MS && Date.now() - openedAt < JUST_OPENED_MS;

  const look = async () => {
    if (Date.now() - lookedAt < LOOK_EVERY_MS) return;
    lookedAt = Date.now();
    await Promise.all([
      newerAppBuild(supabase, Platform.OS as 'ios' | 'android', Updates.runtimeVersion ?? '')
        .then((link) => !stopped && onOld(link))
        // Not known: nobody is kept out for that.
        .catch((e: unknown) => console.warn('[updates] could not ask for a newer build', e)),
      Updates.checkForUpdateAsync()
        .then(async ({ isAvailable }) => {
          if (!isAvailable) return;
          await Updates.fetchUpdateAsync();
          ready = true;
          if (justOpened()) startAgain();
        })
        .catch((e: unknown) => console.warn('[updates] could not bring the new version', e)),
    ]);
  };

  // A link that opens the app, the one that started it included.
  const links = Linking.addEventListener('url', cameForSomething);
  void Linking.getInitialURL().then((url) => url && cameForSomething());

  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') leftAt = Date.now();
    if (state !== 'active' || leftAt === null) return;
    const backAt = Date.now();
    const away = backAt - leftAt;
    leftAt = null;
    clearTimeout(arriving);
    if (away >= AWAY_MS)
      arriving = setTimeout(() => {
        if (cameAt < backAt - ARRIVING_MS) startAgain();
      }, ARRIVING_MS);
    void look();
  });
  void look();
  return () => {
    stopped = true;
    clearTimeout(arriving);
    sub.remove();
    links.remove();
  };
}
