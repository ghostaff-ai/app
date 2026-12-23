import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

// A voice note that hasn't gone yet stays on the phone from the moment it is
// recorded until it is sent or discarded, so a refused send, a sign-in that
// ended, the app closing or the chat being left never lose it (2026-12-11: two
// notes of four minutes were lost to a sign-in another device had ended). One
// per person, organisation and chat (draftKey). Phones only: the web's
// recording is a blob in the page's memory (useVoiceNote).

const PREFIX = 'ghostaff.unsentNote.';

export interface UnsentNote {
  /** The recording, in the app's documents, which the system never clears. */
  uri: string;
  durationMs: number;
  waveform: number[];
}

const folder = () => new Directory(Paths.document, 'unsent-notes');

/** Moves the recording out of the cache and remembers it for this chat; returns where it now is. */
export async function keepUnsentNote(key: string, recording: string, meta: { durationMs: number; waveform: number[] }): Promise<string> {
  const dir = folder();
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(recording);
  await file.move(new File(dir, `${encodeURIComponent(key)}.m4a`), { overwrite: true });
  const kept: UnsentNote = { uri: file.uri, ...meta };
  await AsyncStorage.setItem(PREFIX + key, JSON.stringify(kept));
  return file.uri;
}

/** The note this chat has waiting, if its recording is still on the phone. */
export async function loadUnsentNote(key: string): Promise<UnsentNote | null> {
  const raw = await AsyncStorage.getItem(PREFIX + key);
  if (!raw) return null;
  const note = JSON.parse(raw) as UnsentNote;
  if (new File(note.uri).exists) return note;
  await AsyncStorage.removeItem(PREFIX + key);
  return null;
}

/** Sent or discarded: the recording and its record go. */
export async function forgetUnsentNote(key: string, uri: string): Promise<void> {
  const file = new File(uri);
  if (file.exists) file.delete();
  await AsyncStorage.removeItem(PREFIX + key);
}

/** Forgets every note this person has waiting on this device: they deleted their account. */
export async function forgetUnsentNotes(userId: string): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(`${PREFIX}${userId}:`));
  for (const k of keys) {
    const key = k.slice(PREFIX.length);
    const note = await loadUnsentNote(key);
    if (note) await forgetUnsentNote(key, note.uri);
  }
}
