// Escuchar (docs/decisions/escuchar.md): the programmes an agent publishes and their episodes, as the app shows
// them in Decisiones, below Bandejas, one row per programme.
import type { AgentAppearance } from './appearance';


/** A part of an episode in one of its languages. */
export interface EpisodeSection {
  /** The part's fixed name, the same every week: «Lo que se rompió». */
  name: string;
  /** What it is about this time, in a few words; null when the agent gave none. */
  topic: string | null;
  startMs: number;
}

/** One language of an episode: its audio in the «voice-notes» bucket. */
export interface EpisodeAudio {
  lang: string;
  path: string;
  mediaType: string;
  /** How long it is; null for one published before its length was read from its file. */
  durationMs: number | null;
  /** In order, with this audio's own times; none when it was published without them. */
  sections: EpisodeSection[];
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
  /** Its place in the programme, 1 the first released; never given to another. */
  number: number;
  title: string;
  /** The day it is about, `YYYY-MM-DD`. */
  publishedOn: string;
  /** What it is about in a sentence or two, under its title in the list. */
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
  /** Its agent; `appearance` as agents.appearance, read by appearanceFrom. */
  agent: { name: string; ghost: string; appearance?: AgentAppearance | null } | null;
  name: string;
  description: string | null;
  /** The cover's path in the «documents» bucket, an image its agent posted; null until it has one (agent-images.md). */
  cover: string | null;
  /** Newest first. */
  episodes: Episode[];
}

/** An episode's title as people read it, with its number: «7. La semana de la ley». */
export const numberedTitle = (e: Pick<Episode, 'number' | 'title'>): string => `${e.number}. ${e.title}`;

/** The sections of an audio `durationSeconds` long that start inside it: one past its end can't be played. */
export const sectionsWithin = (sections: EpisodeSection[], durationSeconds: number): EpisodeSection[] =>
  durationSeconds > 0 ? sections.filter((s) => s.startMs < durationSeconds * 1000) : sections;

/** Which section plays at `seconds`; -1 with none. A jump lands a hair before its start, which is already that one. */
export const sectionAt = (sections: EpisodeSection[], seconds: number): number => sections.filter((s) => s.startMs <= seconds * 1000 + 300).length - 1;

/** An episode the person hasn't heard and hasn't started. */
export const isNewEpisode = (e: Episode): boolean => !e.progress || (!e.progress.heard && e.progress.positionMs === 0);

/** Started and not heard: «Seguir» resumes it. */
export const isHalfHeard = (e: Episode): boolean => !!e.progress && !e.progress.heard && e.progress.positionMs > 0;

/** How many episodes of a programme the person hasn't heard: the row's count. */
export const unheardCount = (p: Program): number => p.episodes.filter((e) => !e.progress?.heard).length;

/** How long an episode is in `lang`: what its file says, else what the player found when the person played it. */
export const episodeLength = (e: Episode, lang: string | null): number | null => audioIn(e, lang).durationMs ?? e.progress?.durationMs ?? null;

/** How far the person got, 0 to 1, while halfway and its length is known (in the language they heard it); else null. */
export const heardFraction = (e: Episode): number | null => {
  const length = isHalfHeard(e) ? (e.progress!.durationMs ?? episodeLength(e, e.progress!.lang)) : null;
  return length ? Math.min(1, e.progress!.positionMs / length) : null;
};

/** A length in whole minutes, never 0: «10 min». */
export const wholeMinutes = (ms: number): number => Math.max(1, Math.round(ms / 60_000));

/** The episode «Seguir» resumes: the newest one left halfway, else the newest not heard. */
export const episodeToResume = (p: Program): Episode | null => p.episodes.find(isHalfHeard) ?? p.episodes.find((e) => !e.progress?.heard) ?? null;

/** The audio to play in `lang`, else the episode's first. */
export const audioIn = (e: Episode, lang: string | null): EpisodeAudio => e.audios.find((a) => a.lang === lang) ?? e.audios[0]!;

/** A comment on an episode (escuchar.md, decision 8): a person's, or the answer of an agent one tagged. */
export interface EpisodeComment {
  id: string;
  episodeId: string;
  authorKind: 'person' | 'agent';
  /** The person or the agent; null once they are gone. */
  authorId: string | null;
  authorName: string;
  body: string;
  /** The moment it is about, in the audio of `lang`; null on an answer or without one. */
  atMs: number | null;
  lang: string | null;
  /** The comment it hangs from: answers sit one level under it. */
  parentId: string | null;
  /** On an agent's, the comment that tagged it. */
  answers: string | null;
  /** «working» while a tagged agent writes its answer. */
  state: 'working' | 'done' | 'failed';
  createdAt: string;
  deletedAt: string | null;
}

export interface CommentThread {
  comment: EpisodeComment;
  answers: EpisodeComment[];
}

/**
 * An episode's comments as they are read: by the moment they are about, those about none at the end, and under each
 * its answers in the order they came. One its author deleted stays only while it has answers. `momentOf`: its moment in
 * the language playing (momentIn), as each has its own times.
 */
export function commentThreads(comments: EpisodeComment[], momentOf: (c: EpisodeComment) => number | null = (c) => c.atMs): CommentThread[] {
  const byTime = (a: EpisodeComment, b: EpisodeComment) => Date.parse(a.createdAt) - Date.parse(b.createdAt);
  const answersOf = (id: string) => comments.filter((c) => c.parentId === id && !c.deletedAt).sort(byTime);
  return comments
    .filter((c) => !c.parentId)
    .map((comment) => ({ comment, answers: answersOf(comment.id) }))
    .filter((t) => !t.comment.deletedAt || t.answers.length > 0)
    .sort((a, b) => (momentOf(a.comment) ?? Infinity) - (momentOf(b.comment) ?? Infinity) || byTime(a.comment, b.comment));
}

/** How many comments people read: an agent's answer counts, a deleted one doesn't. */
export const commentCount = (comments: EpisodeComment[]): number => comments.filter((c) => !c.deletedAt).length;

/**
 * The same moment in another of the episode's languages: as far into the same section when both have as many, else as
 * far into the whole. Null when their lengths say nothing.
 */
export function momentIn(from: EpisodeAudio, to: EpisodeAudio, ms: number): number | null {
  if (from.lang === to.lang) return ms;
  const across = (start: number, end: number, start2: number, end2: number) => Math.round(start2 + ((ms - start) / (end - start)) * (end2 - start2));
  if (!from.durationMs || !to.durationMs) return null;
  const i = from.sections.filter((s) => s.startMs <= ms).length - 1;
  if (i < 0 || from.sections.length !== to.sections.length) return Math.min(to.durationMs, across(0, from.durationMs, 0, to.durationMs));
  const end = (a: EpisodeAudio) => a.sections[i + 1]?.startMs ?? a.durationMs!;
  return Math.min(to.durationMs, across(from.sections[i]!.startMs, end(from), to.sections[i]!.startMs, end(to)));
}
