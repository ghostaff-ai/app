import type { ImportPlan } from '@ghostaff/shared';
import { EngineError, IMPORT_BATCH } from '@ghostaff/shared/services';

// Bringing a chat's export into General (docs/plans/ongoing/chat-import.md), a batch of texts or a voice note at a
// time. Every step is safe to repeat, so stopping anywhere loses nothing: the next import brings what is left.

/** How many voice notes go at once. */
const AT_ONCE = 3;
/** This many failing in a row isn't the notes' fault. */
const GIVE_UP = 5;
/**
 * How long to wait before sending a note again when the transcription service is over its quota a minute
 * (`provider_busy`); past the last, the note counts as failed.
 */
export const BUSY_WAITS_MS = [15_000, 30_000, 60_000, 60_000, 120_000];

interface Running {
  /** False once the person left: it stops after what is under way. */
  alive: () => boolean;
  onProgress: (done: number) => void;
  /** The clock, for the tests. */
  wait?: (ms: number) => Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const busy = (e: unknown) => e instanceof EngineError && e.code === 'provider_busy';

export async function bringTexts(texts: ImportPlan['texts'], send: (batch: ImportPlan['texts']) => Promise<unknown>, { alive, onProgress }: Running): Promise<void> {
  for (let at = 0; at < texts.length && alive(); at += IMPORT_BATCH) {
    await send(texts.slice(at, at + IMPORT_BATCH));
    onProgress(Math.min(at + IMPORT_BATCH, texts.length));
  }
}

/** Whether every other note would fail the same: no connection, no permission, the hour's limit, the engine without voice. */
const stopsAll = (e: unknown) => e instanceof EngineError && !busy(e) && (e.code === 'unreachable' || [401, 403, 429, 503].includes(e.status));

/** Brings the voice notes, some at once; how many couldn't be. Throws when going on makes no sense. */
export async function bringVoices(
  voices: ImportPlan['voices'],
  send: (voice: ImportPlan['voices'][number]) => Promise<unknown>,
  { alive, onProgress, wait = sleep }: Running,
): Promise<{ failed: number }> {
  let next = 0;
  let done = 0;
  let failed = 0;
  let inARow = 0;
  let stopped: { error: unknown } | null = null;
  const work = async () => {
    while (next < voices.length && alive() && !stopped) {
      const voice = voices[next++]!;
      try {
        // A busy service takes the same note a little later: sending it again is safe (importVoiceNote).
        for (let tries = 0; ; tries += 1) {
          try {
            await send(voice);
            break;
          } catch (e) {
            if (!busy(e) || tries >= BUSY_WAITS_MS.length || !alive() || stopped) throw e;
            await wait(BUSY_WAITS_MS[tries]!);
          }
        }
        inARow = 0;
      } catch (e) {
        failed += 1;
        inARow += 1;
        if (stopsAll(e) || inARow >= GIVE_UP) stopped ??= { error: e };
      }
      done += 1;
      onProgress(done);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (stopped) throw (stopped as { error: unknown }).error;
  return { failed };
}
