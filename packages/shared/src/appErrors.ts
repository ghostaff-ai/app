// What the app tells the engine about its own errors (apps/mobile/lib/errorLog.ts sends, apps/engine/src/appErrors.ts
// logs). Never what anyone wrote: the error's own words, with secrets blanked, and where it happened.

/** How it was noticed: the app fell, a promise nobody caught, a screen said it to the person, the code logged it, or a screen had nothing to show. */
export const APP_ERROR_KINDS = ['crash', 'unhandled', 'shown', 'logged', 'dead_end'] as const;
export type AppErrorKind = (typeof APP_ERROR_KINDS)[number];

export interface AppError {
  kind: AppErrorKind;
  /** ISO time on the phone. */
  at: string;
  /** The path on screen, such as `/chat/<id>`. */
  path: string;
  name: string;
  message: string;
  code?: string;
  stack?: string;
  /** How many times the same one came before it was sent. */
  times: number;
}

/** What is the same for every error of a launch. */
export interface AppErrorSource {
  platform: string;
  /** The native build, by its fingerprint, and the update running on it. */
  runtime: string | null;
  update: string | null;
  osVersion: string;
}

export const MAX_APP_ERRORS = 20;
