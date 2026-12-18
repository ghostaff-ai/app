// Escuchar (docs/plans/ongoing/escuchar.md): the programmes an agent publishes and their episodes, as the app shows
// them in Decisiones, below Bandejas, one row per programme.

/** One language of an episode: its audio in the «voice-notes» bucket. */
export interface EpisodeAudio {
  lang: string;
  path: string;
  mediaType: string;
}

/** Where the signed-in person is in an episode. */
export interface EpisodeProgress {
  positionMs: number;
  heard: boolean;
  lang: string | null;
  /** How long the episode is, in the language last heard; null until the player has loaded it once. */
  durationMs: number | null;
}

export interface Episode {
  id: string;
  programId: string;
  title: string;
  /** The day it is about, `YYYY-MM-DD`. */
  publishedOn: string;
  summary: string;
  /** The first is the default language. */
  audios: EpisodeAudio[];
  scriptPath: string | null;
  /** The decision it ends with: its file name in por-decidir/, as a decision's recordId. */
  decisionRecordId: string | null;
  progress: EpisodeProgress | null;
}

export interface Program {
  id: string;
  orgId: string;
  agentId: string;
  agent: { name: string; ghost: string } | null;
  name: string;
  description: string | null;
  /** The cover's path in the «documents» bucket, an image its agent posted; null until it has one (agent-images.md). */
  cover: string | null;
  /** Newest first. */
  episodes: Episode[];
}

/** An episode the person hasn't heard and hasn't started. */
export const isNewEpisode = (e: Episode): boolean => !e.progress || (!e.progress.heard && e.progress.positionMs === 0);

/** Started and not heard: «Seguir» resumes it. */
export const isHalfHeard = (e: Episode): boolean => !!e.progress && !e.progress.heard && e.progress.positionMs > 0;

/** How many episodes of a programme the person hasn't heard: the row's count. */
export const unheardCount = (p: Program): number => p.episodes.filter((e) => !e.progress?.heard).length;

/** How far the person got, 0 to 1, while halfway and its length is known; else null. */
export const heardFraction = (e: Episode): number | null =>
  isHalfHeard(e) && e.progress!.durationMs ? Math.min(1, e.progress!.positionMs / e.progress!.durationMs) : null;

/** The episode «Seguir» resumes: the newest one left halfway, else the newest not heard. */
export const episodeToResume = (p: Program): Episode | null => p.episodes.find(isHalfHeard) ?? p.episodes.find((e) => !e.progress?.heard) ?? null;

/** The audio to play in `lang`, else the episode's first. */
export const audioIn = (e: Episode, lang: string | null): EpisodeAudio => e.audios.find((a) => a.lang === lang) ?? e.audios[0]!;
