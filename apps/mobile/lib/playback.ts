// The audio playing in the app, if any: one at a time, as in any messenger.
// The chat's audios (AudioClip) claim it when they play, and recording a voice
// note pauses it, as WhatsApp does (Jaime, 2026-12-10).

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
