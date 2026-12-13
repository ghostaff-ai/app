import type { ImportPlan } from '@ghostaff/shared';
import { EngineError, IMPORT_BATCH } from '@ghostaff/shared/services';

// Bringing a chat's export into General (docs/plans/ongoing/chat-import.md), a batch of texts or a voice note at a
// time. Every step is safe to repeat, so stopping anywhere loses nothing: the next import brings what is left.

/** How many voice notes go at once. */
const AT_ONCE = 3;
/** This many failing in a row isn't the notes' fault. */
const GIVE_UP = 5;

interface Running {
  /** False once the person left: it stops after what is under way. */
  alive: () => boolean;
  onProgress: (done: number) => void;
}

export async function bringTexts(texts: ImportPlan['texts'], send: (batch: ImportPlan['texts']) => Promise<unknown>, { alive, onProgress }: Running): Promise<void> {
  for (let at = 0; at < texts.length && alive(); at += IMPORT_BATCH) {
    await send(texts.slice(at, at + IMPORT_BATCH));
    onProgress(Math.min(at + IMPORT_BATCH, texts.length));
  }
}

/** Whether every other note would fail the same: no connection, no permission, the hour's limit, the engine without voice. */
const stopsAll = (e: unknown) => e instanceof EngineError && (e.code === 'unreachable' || [401, 403, 429, 503].includes(e.status));

/** Brings the voice notes, some at once; how many couldn't be. Throws when going on makes no sense. */
export async function bringVoices(
  voices: ImportPlan['voices'],
  send: (voice: ImportPlan['voices'][number]) => Promise<unknown>,
  { alive, onProgress }: Running,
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
        await send(voice);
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
