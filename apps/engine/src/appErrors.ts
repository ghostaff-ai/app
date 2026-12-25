// The app's own errors (apps/mobile/lib/errorLog.ts), written to the engine's log so one place has them all:
// `engine.app.error.reported`, one line each, a WARNING so that a phone's trouble never sets off the engine's alerts.
// Read them with (scripts/env.sh names the project):
//   gcloud logging read 'jsonPayload.message="engine.app.error.reported"' --project <project> --freshness 7d

import { APP_ERROR_KINDS, MAX_APP_ERRORS } from '@ghostaff/shared';
import { log } from './log';

export const MAX_APP_ERRORS_BODY = 256 * 1024;
/** Sends per person and hour. */
export const APP_ERROR_SENDS_PER_HOUR = 120;

const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
const object = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** Logs what the app of `userId` sends; how many. What isn't an error is skipped: an older or newer app may send other things. */
export function logAppErrors(userId: string, body: unknown): number {
  const { source, errors } = object(body);
  const from = object(source);
  let logged = 0;
  for (const raw of (Array.isArray(errors) ? errors : []).slice(0, MAX_APP_ERRORS)) {
    const e = object(raw);
    const kind = APP_ERROR_KINDS.find((k) => k === e.kind);
    const name = text(e.name, 100);
    if (!kind || !name) continue;
    // Every string goes through the log's own redaction, though the phone did it too.
    log.warn('engine.app.error.reported', {
      kind,
      name,
      errorMessage: text(e.message, 500),
      code: text(e.code, 60),
      stack: text(e.stack, 6000),
      path: text(e.path, 300),
      at: text(e.at, 40),
      times: typeof e.times === 'number' ? e.times : 1,
      userId,
      platform: text(from.platform, 20),
      osVersion: text(from.osVersion, 40),
      runtime: text(from.runtime, 80),
      update: text(from.update, 80),
    });
    logged++;
  }
  return logged;
}
