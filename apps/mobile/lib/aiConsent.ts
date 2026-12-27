import { AI_CONSENT_VERSION, type AiProvider, type Connection, withTimeout } from '@ghostaff/shared';
import { agreeToAi, hasAgreedToAi, withdrawAiConsent } from '@ghostaff/shared/services';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import { readsSettled, useCached, writeCache } from './cache';
import { listText } from './listText';
import { supabase } from './supabase';

// The permission before a person's data goes to an AI, asked once per person (docs/plans/ongoing/public-release.md):
// the way in reads it ((app)/_layout.tsx), «Tus datos y la IA» gives it, and the page of that name in «Tu cuenta» takes it back.

/** With the version of the words, so newer ones are asked again whatever the phone kept. */
const keyOf = (userId: string) => `aiConsent:${AI_CONSENT_VERSION}:${userId}`;

/** The way in waits this long to know, the first time: on a dead network a phone takes a minute to fail. */
export const CONSENT_WAIT_MS = 5_000;
/** Between one try that failed and the next: twice as long each time, up to a minute. */
export const FIRST_RETRY_MS = 3_000;
const LAST_RETRY_MS = 60_000;

/**
 * Whether the person has agreed; `known` once that can be told from «not yet read». Kept on the phone once they have,
 * so nobody waits for it again. When it can't be read and nothing was kept, `error` says so: the layout lets them in to
 * what they have, keeps back what they write in the chats, and asks once it can be read. It goes on trying by itself, since
 * a single read that failed is no lost connection (connection.ts) and nothing else would read it again. It is read again
 * on coming back to the app too: taken back on another device, this one closes as well.
 */
export function useAiConsent(userId: string | null) {
  const read = useCallback(() => withTimeout(CONSENT_WAIT_MS, hasAgreedToAi(supabase, userId!)), [userId]);
  const { data, error, reload } = useCached<boolean | null>(userId ? keyOf(userId) : null, userId ? read : null, null);
  const failed = data === null && !!error;
  useEffect(() => {
    if (!failed) return;
    let timer: ReturnType<typeof setTimeout>;
    let done = false;
    let wait = FIRST_RETRY_MS;
    // The next try is set when this one ends, not by a render: one that fails at once may draw nothing new.
    const again = async () => {
      await reload();
      if (done) return;
      wait = Math.min(wait * 2, LAST_RETRY_MS);
      timer = setTimeout(() => void again(), wait);
    };
    timer = setTimeout(() => void again(), wait);
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [failed, reload]);
  useEffect(() => {
    if (!userId) return;
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reload();
    });
    return () => app.remove();
  }, [userId, reload]);
  return { agreed: data === true, known: data !== null, error: data === null ? error : null, reload };
}

/** Keeps that the person agreed; the way in goes on by itself. */
export async function agree(userId: string): Promise<void> {
  await agreeToAi(supabase);
  // A read from before would say no again.
  await readsSettled(keyOf(userId));
  writeCache(keyOf(userId), true);
}

/** Takes the permission back; the way in closes by itself, on the step that asks for it. */
export async function takeBack(userId: string): Promise<void> {
  await withdrawAiConsent(supabase);
  // A read from before would say yes again.
  await readsSettled(keyOf(userId));
  writeCache(keyOf(userId), false);
}

/** Who an AI account sends the data to, and where. */
const WHO: Record<AiProvider, { name: string; where: string }> = {
  claude: { name: 'Anthropic (Claude)', where: 'en Estados Unidos' },
  anthropic: { name: 'Anthropic (Claude)', where: 'en Estados Unidos' },
  openai: { name: 'OpenAI', where: 'en Estados Unidos' },
  vertex: { name: 'Google Cloud', where: 'en la Unión Europea' },
};
const ALL = [WHO.claude, WHO.openai, WHO.vertex];

/** The AIs a space's agents use now, each once, and those it could use another day. */
export function whoGetsIt(items: readonly Connection[]): { now: { name: string; where: string }[]; others: string } {
  const used = new Set(items.filter((i) => i.kind === 'ai' && i.forAgents).map((i) => WHO[i.provider as AiProvider]?.name));
  const now = ALL.filter((w) => used.has(w.name));
  return { now, others: listText(ALL.filter((w) => !used.has(w.name)).map((w) => w.name), 'o') };
}
