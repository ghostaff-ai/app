import { type DevicePlatform, type PushData, readPushTag } from '@ghostaff/shared';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { appEnv } from '../env';

// The phone's side of push, and the only file that imports expo-notifications
// (pushClient.web.ts answers for the web). The engine sends straight to APNs
// and FCM with the native token, never through Expo's push service
// (docs/decisions/decision-notifications.md).

export type Permission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export interface Device {
  token: string;
  platform: DevicePlatform;
  apnsEnvironment: 'production' | 'sandbox' | null;
  bundleId: string;
  /** This app takes a read chat's push away when told (clearReadPushes). */
  clears: boolean;
}

// The engine's FCM messages name this channel. Android 8+ drops a notification
// whose channel doesn't exist, and Android 13 shows no permission dialog until
// one does, so it is made before asking and before reading the token.
const CHANNEL_ID = 'default';
let channel: Promise<void> | null = null;

function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  channel ??= Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Avisos',
    importance: Notifications.AndroidImportance.HIGH,
  })
    .then(() => undefined)
    .catch(() => {
      channel = null;
    });
  return channel;
}

function toPermission(s: Notifications.NotificationPermissionsStatus): Permission {
  if (s.granted) return 'granted';
  if (s.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
  // Android says `denied` both before the first ask (on some versions) and after
  // a refusal; only `canAskAgain` tells them apart.
  return s.canAskAgain ? 'undetermined' : 'denied';
}

export async function permission(): Promise<Permission> {
  await ensureChannel();
  return toPermission(await Notifications.getPermissionsAsync());
}

export async function requestPermission(): Promise<Permission> {
  await ensureChannel();
  return toPermission(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } }));
}

/**
 * This phone's native token, or null when there is none to register: not
 * allowed, no Firebase file in this Android build, a simulator without push.
 * Never throws: a phone that can't register just gets no pushes.
 */
export async function deviceToken(): Promise<Device | null> {
  try {
    if ((await permission()) !== 'granted') return null;
    const { data } = await Notifications.getDevicePushTokenAsync();
    if (typeof data !== 'string' || data.length === 0) return null;
    if (Platform.OS === 'ios') {
      return {
        token: data,
        platform: 'ios',
        // A dev build is signed for Apple's sandbox gateway; beta and the store app for production.
        apnsEnvironment: appEnv === 'dev' ? 'sandbox' : 'production',
        bundleId: Constants.expoConfig?.ios?.bundleIdentifier ?? '',
        clears: await clearing,
      };
    }
    return { token: data, platform: 'android', apnsEnvironment: null, bundleId: Constants.expoConfig?.android?.package ?? '', clears: await clearing };
  } catch {
    return null;
  }
}

function asPushData(raw: Record<string, unknown>): PushData | null {
  const { kind, orgId, route } = raw;
  // A notice (a bank's permission about to end) opens the page it names, as a reply opens its chat.
  if (kind !== 'reply' && kind !== 'daily' && kind !== 'notice') return null;
  // Only a path inside the app: a push never opens anything else.
  if (typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//')) return null;
  return typeof orgId === 'string' && orgId ? { kind, orgId, route } : { kind, route };
}

/**
 * Our keys out of a received push, or null when it isn't one of ours. On an
 * iPhone, expo-notifications fills `content.data` only from a `body` key that
 * Expo's push service writes; a push sent straight to APNs keeps its keys
 * beside `aps`, which it hands over as the trigger's payload. On Android they
 * are the FCM message's data, in `content.data`.
 */
export function pushDataOf(request: Notifications.NotificationRequest): PushData | null {
  return asPushData(keysOf(request));
}

function keysOf(request: Notifications.NotificationRequest): Record<string, unknown> {
  const trigger = request.trigger;
  if (trigger && 'type' in trigger && trigger.type === 'push' && trigger.payload) {
    const { aps: _aps, ...keys } = trigger.payload;
    return keys;
  }
  return (request.content.data as Record<string, unknown> | null) ?? {};
}

// A tap can reach us twice: as the last response (the one that started the
// app) and through the listener. One delivery is one tap.
let lastTap: string | null = null;

function deliver(response: Notifications.NotificationResponse, cb: (data: PushData) => void): void {
  if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const key = `${response.notification.request.identifier}@${response.notification.date}`;
  if (key === lastTap) return;
  lastTap = key;
  // Handled: a later remount mustn't open it again.
  Notifications.clearLastNotificationResponse();
  const data = pushDataOf(response.notification.request);
  if (data) cb(data);
}

/** Calls `cb` for each tap on one of our pushes, the one that started the app included; returns how to stop. */
export function onTap(cb: (data: PushData) => void): () => void {
  const launch = Notifications.getLastNotificationResponse();
  if (launch) deliver(launch, cb);
  const sub = Notifications.addNotificationResponseReceivedListener((r) => deliver(r, cb));
  return () => sub.remove();
}

/** While the app is open, a push for which `hide` says true isn't shown; any other is. */
export function setForegroundFilter(hide: (data: PushData) => boolean): void {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      // A silent push (clearReadPushes) comes through here too on Android, and would be drawn empty.
      if (readChatOf(keysOf(n.request))) return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
      const data = pushDataOf(n.request);
      const show = !(data && hide(data));
      // On Android a silent one doesn't drop down, so a shown push keeps its sound.
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
}

/**
 * What a push in the notification centre opens, and in which organisation; null when it isn't one of ours. One that
 * came with the app closed was drawn by Android itself, which keeps none of its data: expo-notifications lists it
 * under an identifier of its own, `expo-notifications://foreign_notifications?tag=…&id=0`, and the tag says it
 * (pushTag, set by the engine).
 */
function opens(request: Notifications.NotificationRequest): Pick<PushData, 'orgId' | 'route'> | null {
  return pushDataOf(request) ?? readPushTag(tagOf(request));
}

/** The tag Android has a push under. One the app drew has it as its identifier, where an iPhone has the collapse id. */
function tagOf({ identifier }: Notifications.NotificationRequest): string {
  const foreign = /^expo-notifications:\/\/foreign_notifications\?(?:.*&)?tag=([^&]*)/.exec(identifier)?.[1];
  return foreign ? decodeURIComponent(foreign) : identifier;
}

/** The conversation a push in the notification centre is of: what the engine gave it as its collapse id. */
function conversationOf(request: Notifications.NotificationRequest): string {
  const tag = tagOf(request);
  return readPushTag(tag)?.collapseId ?? tag;
}

/**
 * Takes every push that opens `route` in the organisation `orgId` off the phone's notification centre, and those of
 * no organisation: called when that screen is on view, so a chat once opened leaves no push behind. Never throws: a
 * push left there is only clutter.
 */
export async function dismissRoute(route: string, orgId: string | null): Promise<void> {
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    const ours = presented.filter((n) => {
      const to = opens(n.request);
      return to?.route === route && (!to.orgId || to.orgId === orgId);
    });
    await Promise.all(ours.map((n) => Notifications.dismissNotificationAsync(n.request.identifier)));
  } catch {
    // Nothing to repair: the next visit to the screen tries again.
  }
}

const CLEAR_TASK = 'ghostaff.clearReadPushes';
/** The phone's clock against the engine's, and a push's way to the phone. */
const CLOCK_SLACK_MS = 2_000;
/** Whether this phone takes read chats' pushes away: false until the task is registered, and where it can't be. */
let clearing: Promise<boolean> = Promise.resolve(false);

/** The chat a silent `clear` push says was read, and when it was sent; null for any other push. */
function readChatOf(keys: Record<string, unknown>): { thread: string; sentAt: number } | null {
  const { kind, thread } = keys;
  const sentAt = Number(keys.sentAt);
  return kind === 'clear' && typeof thread === 'string' && thread && Number.isFinite(sentAt) ? { thread, sentAt } : null;
}

/**
 * Takes a chat's push off this phone once the person has read it on another device: the engine sends a silent push
 * that wakes the app, closed too, and this runs with no screen. Called from entry.ts as the app's code loads, or a
 * closed app would wake without it. An iPhone wakes an app only a few times an hour, and never one the person
 * swiped away: there the push stays until the chat is opened.
 */
export function clearReadPushes(): void {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(CLEAR_TASK, async ({ data }) => {
    const read = data && 'data' in data ? readChatOf(data.data ?? {}) : null;
    if (!read) return Notifications.BackgroundNotificationTaskResult.NoData;
    const presented = await Notifications.getPresentedNotificationsAsync();
    const old = presented.filter((n) => {
      // Seconds on an iPhone, milliseconds on Android.
      const at = Platform.OS === 'ios' ? n.date * 1000 : n.date;
      return conversationOf(n.request) === read.thread && at <= read.sentAt + CLOCK_SLACK_MS;
    });
    await Promise.all(old.map((n) => Notifications.dismissNotificationAsync(n.request.identifier)));
    return Notifications.BackgroundNotificationTaskResult.NewData;
  });
  clearing = Notifications.registerTaskAsync(CLEAR_TASK).then(
    () => true,
    (e: unknown) => {
      console.warn('push: this phone cannot clear read chats', e);
      return false;
    },
  );
}
