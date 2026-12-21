import type { Track } from '@/lib/player';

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
// next message of its chat is an audio too, that one starts. Each chat's list
// says which audio follows which (audioChain) and what each is (audioTrack), and
// it is kept here after the chat closes or its bubble scrolls off, so the next
// one plays on under the bar on top, on whatever screen the person has gone to
// (Álvaro, 2026-12-21). The app's player (lib/player.tsx) asks when one ends.

const following = new Map<string, Track>();

/**
 * A chat's audios, `tracks` by path, and which follows which (`chain`): what plays after each from now on.
 * An audio of the chat that no longer has one after it (its next message deleted) loses it.
 */
export function followAudios(chain: ReadonlyMap<string, string>, tracks: ReadonlyMap<string, Track>): void {
  for (const path of tracks.keys()) {
    const next = chain.get(path);
    const track = next === undefined ? undefined : tracks.get(next);
    if (track) following.set(path, track);
    else following.delete(path);
  }
}

/** The audio that follows `path` in its chat; null when nothing does, or it was never in a chat. */
export function nextAudio(path: string): Track | null {
  return following.get(path) ?? null;
}
