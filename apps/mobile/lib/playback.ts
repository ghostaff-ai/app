import { createContext } from 'react';

// The audio playing in the app, if any: one at a time, as in any messenger.
// The app's player (lib/player.tsx, which plays the chat's audios and the
// programmes' episodes) and a voice note not yet sent (UnsentNotePlayer) claim
// it when they play, and recording a voice note pauses it, as WhatsApp does
// (Jaime, 2026-12-10).

/** What is needed of a player here: expo-audio's AudioPlayer, or a test's stand-in. */
export interface Pausable {
  pause(): void;
}

let playing: Pausable | null = null;

/** About to play `player`: the one playing before it pauses. */
export function claimPlayback(player: Pausable): void {
  if (playing && playing !== player) playing.pause();
  playing = player;
}

/** `player` is gone (its bubble left the screen): nothing to pause any more. */
export function releasePlayback(player: Pausable): void {
  if (playing === player) playing = null;
}

/** Something else needs the sound (a voice note starts): the audio playing pauses, keeping its place. */
export function pausePlayback(): void {
  playing?.pause();
}

// Voice notes play one after another, as in WhatsApp: when one ends and the very
// next message of the chat is an audio too, that one starts. The chat's list
// says which audio follows which (NextAudio, from audioChain); each audio on
// screen registers how to start it, and which audio follows it, by its path.
// The app's player (lib/player.tsx) asks when one ends: leave the chat and the
// audio playing ends there.

/** The audio that follows each one in the chat on screen, by path; none outside a chat. */
export const NextAudio = createContext<ReadonlyMap<string, string>>(new Map());

const onScreen = new Map<string, { start: () => void; next: string | null }>();

/** `path` is on screen, starts with `start`, and `next` follows it; the returned function takes it off. */
export function registerAudio(path: string, start: () => void, next: string | null = null): () => void {
  const entry = { start, next };
  onScreen.set(path, entry);
  return () => {
    if (onScreen.get(path) === entry) onScreen.delete(path);
  };
}

/** The audio that follows `path` in the chat on screen; null when it isn't on screen, or nothing follows. */
export function nextAudio(path: string): string | null {
  return onScreen.get(path)?.next ?? null;
}

/** Starts the audio at `path` if it is on screen; false when it isn't (scrolled far off, or gone). */
export function startAudio(path: string): boolean {
  const entry = onScreen.get(path);
  if (!entry) return false;
  entry.start();
  return true;
}
