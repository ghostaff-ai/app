// The runner's one way to log: `log.info/warn/error('runner.<domain>.<action>.<outcome>', attrs)`, one JSON line
// Cloud Logging reads with its severity, the run's id on every line (the engine's lines for the run carry the same
// id as `runId`, and its organisation), a thrown value under `error`. The shape and the redaction are the engine's
// (packages/shared/src/log.ts); on top, every secret this run holds is blanked by value.

import { createLog } from '@ghostaff/shared/log';
import { redact } from './lib';

/** Every secret this run holds, so none is ever printed, reported or kept in the transcript. */
export const secrets: string[] = [];

export const log = createLog({
  base: { runId: process.env.GHOSTAFF_RUN || undefined },
  hide: (text) => redact(text, secrets),
});
