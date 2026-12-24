import { AI_CONSENT_VERSION, type AiProvider, type Connection } from '@ghostaff/shared';
import { agreeToAi, hasAgreedToAi } from '@ghostaff/shared/services';
import { useCallback } from 'react';
import { readsSettled, useCached, writeCache } from './cache';
import { listText } from './listText';
import { supabase } from './supabase';

// The permission before a person's data goes to an AI, asked once per person (docs/plans/ongoing/public-release.md):
// the way in reads it ((app)/_layout.tsx) and «Tus datos y la IA» changes it.

/** With the version of the words, so newer ones are asked again whatever the phone kept. */
const keyOf = (userId: string) => `aiConsent:${AI_CONSENT_VERSION}:${userId}`;

/**
 * Whether the person has agreed; `known` once that can be told from «not yet read». Kept on the phone once they have,
 * so nobody waits for it again. When it can't be read and nothing was kept, `error` says so: the layout lets them in to
 * what they have, sends nothing of theirs, and asks once it can be read.
 */
export function useAiConsent(userId: string | null) {
  const read = useCallback(() => hasAgreedToAi(supabase, userId!), [userId]);
  const { data, error, reload } = useCached<boolean | null>(userId ? keyOf(userId) : null, userId ? read : null, null);
  return { agreed: data === true, known: data !== null, error: data === null ? error : null, reload };
}

/** Keeps that the person agreed; the way in goes on by itself. */
export async function agree(userId: string): Promise<void> {
  await agreeToAi(supabase);
  // A read from before would say no again.
  await readsSettled(keyOf(userId));
  writeCache(keyOf(userId), true);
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
