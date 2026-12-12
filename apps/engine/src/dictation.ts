// A note spoken on a card instead of typed (docs/plans/ongoing/card-media.md, Álvaro 2026-12-12): the audio comes in,
// its text goes back, and nothing is kept. The text goes into the card's note box, where the person sees it before
// answering, and the agent reads it as the note it is. Same transcriber and the same hourly limit as the chat's
// voice notes (voiceNotes.ts).

import type { SupabaseClient } from '@supabase/supabase-js';
import { Refusal } from './connections';
import { isUuid } from './files';
import { audioType, type NoteLimiter, readAudio, type Transcriber } from './transcribe';

export interface DictationDeps {
  transcriber?: Transcriber;
  limiter: NoteLimiter;
  /** The database as the signed-in person, row-level security included. */
  asPerson(accessToken: string): SupabaseClient;
}

export interface SpokenNote {
  contentType: string | undefined;
  contentLength: string | undefined;
  body: ReadableStream<Uint8Array> | null;
}

/** The text of a note spoken by a member of `orgId`; '' when nobody spoke. */
export async function dictate(deps: DictationDeps, userId: string, accessToken: string, orgId: string, note: SpokenNote): Promise<{ text: string }> {
  if (!deps.transcriber) throw new Refusal(503, 'transcription_off', 'voice notes are not configured on this engine');
  if (!isUuid(orgId)) throw new Refusal(400, 'bad_request', 'organisation id');
  // Only for a member: it costs the platform a transcription.
  const { data, error } = await deps.asPerson(accessToken).from('memberships').select('org_id').eq('org_id', orgId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Refusal(404, 'not_found', 'organisation not found');
  const mimeType = audioType(note.contentType);
  if (!deps.limiter.take(userId)) throw new Refusal(429, 'too_many', 'too many voice notes in the last hour');
  const audio = await readAudio(note);
  try {
    return { text: (await deps.transcriber.transcribe(audio, mimeType)).trim() };
  } catch (e) {
    throw e instanceof Refusal ? e : new Refusal(502, 'provider_unavailable', 'the note could not be transcribed');
  }
}
