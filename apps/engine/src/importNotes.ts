// A voice note of an imported chat (docs/plans/ongoing/chat-import.md): an owner's browser sends them one at a
// time, and each becomes a message of General with its own date, its audio as m4a and its transcript. It is
// history: nobody is told and no agent answers it.
//
// The same call again takes up wherever the last one stopped: nothing more for a note already transcribed (or
// deleted since), its transcription for one that only has its audio.

import { randomUUID } from 'node:crypto';
import type { ChatMessage, VoicePart } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Refusal, requireOwner, type Store } from './connections';
import { log } from './log';
import { MAX_AUDIO_BYTES, type NoteLimiter } from './transcribe';
import { transcribeMessage, type VoiceNoteDeps } from './voiceNotes';

/** Who wrote a note and when, as the database's import_voice_note takes it. */
export interface ImportedNote {
  key: string;
  at: string;
  /** A member's id, or null for a sender who is none, signed with `name`. */
  author: string | null;
  name: string;
  /** «Reenviado de Molinos:», when the words aren't the sender's. */
  forwarded?: string;
}

export interface ImportStore {
  /** The organisation's General. */
  general(orgId: string): Promise<string>;
  /** The message an imported note became; null when it isn't in yet. */
  imported(orgId: string, key: string): Promise<string | null>;
  /** Writes the note's message as `id`, for an owner; another id when the note was already in. */
  write(importer: string, orgId: string, note: ImportedNote, id: string, part: VoicePart): Promise<string>;
}

export interface ImportNoteDeps extends Omit<VoiceNoteDeps, 'limiter'> {
  store: Pick<Store, 'membership'>;
  imports?: ImportStore;
  toM4a(ogg: Uint8Array): Promise<Uint8Array>;
  /** Notes an hour per organisation. */
  limiter: NoteLimiter;
}

/** A guard against a runaway client. Short notes, three at a time, can reach it: the screen then says to go on later. */
export const IMPORTED_NOTES_PER_HOUR = 2000;
/** The audio and the few fields beside it. */
export const MAX_NOTE_BODY = MAX_AUDIO_BYTES + 64 * 1024;
/** Other apps' notes have no ten-minute limit; a length past this is a mistake. */
const MAX_DURATION_MS = 6 * 3_600_000;

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

export async function importVoiceNote(deps: ImportNoteDeps, userId: string, orgId: string, form: FormData): Promise<{ transcription: VoicePart['transcription'] | null }> {
  const { voice, transcriber, imports } = deps;
  if (!voice || !transcriber || !imports) throw new Refusal(503, 'transcription_off', 'voice notes are not configured on this engine');
  await requireOwner(deps.store, orgId, userId);

  const field = (name: string) => {
    const v = form.get(name);
    return typeof v === 'string' ? v : '';
  };
  const note: ImportedNote = { key: field('key'), at: field('at'), author: field('author') || null, name: field('name'), ...(field('forwarded') ? { forwarded: field('forwarded') } : {}) };
  const audio = form.get('audio');
  if (!note.key || Number.isNaN(Date.parse(note.at)) || (note.author && !isUuid(note.author)) || !(audio instanceof Blob) || audio.size === 0) {
    throw new Refusal(400, 'bad_request', 'key, at, author or name, and audio are required');
  }
  if (audio.size > MAX_AUDIO_BYTES) throw new Refusal(413, 'too_large', `audio over ${MAX_AUDIO_BYTES} bytes`);

  let message: ChatMessage | null = null;
  const before = await imports.imported(orgId, note.key);
  if (before) {
    message = await voice.message(before);
    const left = message?.parts.find((p): p is VoicePart => p.type === 'voice')?.transcription;
    if (left !== 'pending' && left !== 'failed') return { transcription: left ?? null };
  }
  if (!deps.limiter.take(orgId)) throw new Refusal(429, 'too_many', 'too many voice notes in the last hour');
  if (!message) {
    const ms = Number(field('durationMs'));
    const id = await keep(deps, voice, imports, userId, orgId, note, new Uint8Array(await audio.arrayBuffer()), ms > 0 && ms <= MAX_DURATION_MS ? Math.round(ms) : null);
    message = await voice.message(id);
  }
  if (!message) return { transcription: null };
  const transcription = await transcribeMessage(deps, message);
  log.info('engine.import.note.ok', { orgId, bytes: audio.size, transcription });
  return { transcription };
}

/** Stores the audio and writes its message; the audio goes if it can't be, or if the note came in meanwhile. */
async function keep(
  deps: ImportNoteDeps,
  voice: NonNullable<VoiceNoteDeps['voice']>,
  imports: ImportStore,
  userId: string,
  orgId: string,
  note: ImportedNote,
  ogg: Uint8Array,
  durationMs: number | null,
): Promise<string> {
  const m4a = await deps.toM4a(ogg);
  if (m4a.byteLength > MAX_AUDIO_BYTES) throw new Refusal(413, 'too_large', `audio over ${MAX_AUDIO_BYTES} bytes`);
  const id = randomUUID();
  const path = `${orgId}/${await imports.general(orgId)}/${id}.m4a`;
  await voice.putAudio(path, m4a, 'audio/mp4');
  const drop = () => voice.removeAudio(path).catch((e: unknown) => log.warn('engine.import.audio.remove.failed', { orgId, error: e }));
  let written: string;
  try {
    written = await imports.write(userId, orgId, note, id, { type: 'voice', path, mediaType: 'audio/mp4', durationMs, transcription: 'pending' });
  } catch (e) {
    // The answer may be all that was lost: the audio of a message that was written stays.
    if ((await imports.imported(orgId, note.key)) === id) return id;
    await drop();
    throw e;
  }
  if (written !== id) await drop();
  return written;
}

export function supabaseImportStore(admin: SupabaseClient): ImportStore {
  const check = <T>(r: { data: T; error: { code?: string; message: string } | null }): T => {
    if (r.error?.code === '42501') throw new Refusal(403, 'not_owner', 'only an owner imports a chat');
    // The database's word on a key, a date or an author that is none.
    if (r.error && /^(22|23514)/.test(r.error.code ?? '')) throw new Refusal(400, 'bad_request', r.error.message);
    if (r.error) throw r.error;
    return r.data;
  };
  return {
    async general(orgId) {
      return check(await admin.rpc('general_chat', { target_org: orgId })) as string;
    },
    async imported(orgId, key) {
      const row = check(await admin.from('messages').select('id').eq('org_id', orgId).eq('import_key', key).maybeSingle());
      return (row as { id: string } | null)?.id ?? null;
    },
    async write(importer, orgId, note, id, part) {
      return check(await admin.rpc('import_voice_note', { importer, target_org: orgId, item: note, new_id: id, voice: part })) as string;
    },
  };
}
