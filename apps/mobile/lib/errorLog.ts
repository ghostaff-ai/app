import { type AppError, type AppErrorKind, type AppErrorSource, MAX_APP_ERRORS, onErrorShown } from '@ghostaff/shared';
import { describeError, redact } from '@ghostaff/shared/log';
import { type EngineAccess, reportAppErrors } from '@ghostaff/shared/services';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

// Every error of the app, to the engine's log (apps/engine/src/appErrors.ts): one that brings it down, a promise
// nobody caught, one a screen put into words, one the code logged, and a screen with nothing to show. No outside
// service: our own engine, our own Google Cloud.
//
// Kept on the phone until it is sent, so a crash is told at the next launch and one before sign-in once there is
// someone signed in. The same error again only counts up.

const KEY = 'ghostaff.errorLog';
/** What waits on the phone at most; past it the oldest go. */
const MAX_WAITING = 60;
const SEND_AFTER_MS = 3_000;
const RETRY_AFTER_MS = 60_000;

let waiting: AppError[] = [];
let path = '/';
let engine: EngineAccess | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
let started = false;

const source = (): AppErrorSource => ({
  platform: Platform.OS,
  osVersion: String(Platform.Version ?? ''),
  runtime: Updates.runtimeVersion ?? null,
  update: Updates.updateId ?? null,
});

const keep = () => AsyncStorage.setItem(KEY, JSON.stringify(waiting)).catch(() => {});

function later(ms: number): void {
  if (timer || !engine || !waiting.length) return;
  timer = setTimeout(() => {
    timer = undefined;
    void send();
  }, ms);
}

async function send(): Promise<void> {
  if (sending || !engine || !waiting.length) return;
  sending = true;
  const batch = waiting.slice(0, MAX_APP_ERRORS);
  waiting = waiting.slice(batch.length);
  let failed = false;
  try {
    await reportAppErrors(engine, source(), batch);
  } catch {
    // Not reported in turn, or it would never end: they wait for the next try.
    failed = true;
    waiting = [...batch, ...waiting].slice(-MAX_WAITING);
  }
  sending = false;
  void keep();
  later(failed ? RETRY_AFTER_MS : SEND_AFTER_MS);
}

/** Notes an error, to be sent. `label` is what the code said about it. */
export function noteError(kind: AppErrorKind, e: unknown, label = ''): void {
  if (!started) return;
  const { name, message = '', code, stack } = describeError(e);
  const said = [redact(label), message].filter(Boolean).join(': ');
  const same = waiting.find((w) => w.name === name && w.message === said && w.path === path && w.code === code);
  if (same) same.times++;
  else waiting = [...waiting, { kind, at: new Date().toISOString(), path, name, message: said, ...(code ? { code } : {}), ...(stack ? { stack } : {}), times: 1 }].slice(-MAX_WAITING);
  void keep();
  later(SEND_AFTER_MS);
}

/** The path on screen, for the errors from now on. */
export function errorsAt(next: string): void {
  path = next;
}

/** Whom to send them as; null when nobody is signed in, and they wait. */
export function sendErrorsTo(next: EngineAccess | null): void {
  engine = next;
  clearTimeout(timer);
  timer = undefined;
  later(SEND_AFTER_MS);
}

type GlobalHandler = (e: unknown, fatal?: boolean) => void;
interface Globals {
  ErrorUtils?: { getGlobalHandler: () => GlobalHandler; setGlobalHandler: (h: GlobalHandler) => void };
  HermesInternal?: { enablePromiseRejectionTracker?: (o: { allRejections: boolean; onUnhandled: (id: number, e: unknown) => void }) => void };
  addEventListener?: (type: string, hear: (event: { error?: unknown; message?: string; reason?: unknown }) => void) => void;
}

/** Starts listening, once, before anything is drawn. */
export function startErrorLog(): void {
  if (started) return;
  started = true;
  void AsyncStorage.getItem(KEY)
    .then((raw) => {
      const before = raw ? (JSON.parse(raw) as AppError[]) : [];
      waiting = [...before, ...waiting].slice(-MAX_WAITING);
      later(SEND_AFTER_MS);
    })
    .catch(() => {});

  const g = globalThis as unknown as Globals;
  if (Platform.OS === 'web') {
    g.addEventListener?.('error', (event) => noteError('crash', event.error ?? event.message));
    g.addEventListener?.('unhandledrejection', (event) => noteError('unhandled', event.reason));
  } else {
    const before = g.ErrorUtils?.getGlobalHandler();
    g.ErrorUtils?.setGlobalHandler((e, fatal) => {
      noteError('crash', e);
      before?.(e, fatal);
    });
    g.HermesInternal?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_id, e) => noteError('unhandled', e) });
  }

  onErrorShown((e, said) => noteError('shown', e, said.kind));

  for (const level of ['warn', 'error'] as const) {
    const write = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      write(...args);
      const label = args.filter((a) => typeof a === 'string').join(' ');
      const thrown = args.find((a) => a && typeof a === 'object');
      noteError('logged', thrown ?? label, thrown ? label : '');
    };
  }
}
