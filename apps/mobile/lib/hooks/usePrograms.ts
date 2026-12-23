import { audioIn, describeError, type Episode, numberedTitle, type Program, withTimeout } from '@ghostaff/shared';
import { deleteEpisode, listPrograms, renameProgram } from '@ghostaff/shared/services';
import { useCallback, useState } from 'react';
import { peekCache, readsSettled, useCached, writeCache } from '@/lib/cache';
import { personColour } from '@/lib/chat';
import { followPlaces, readingPlaces } from '@/lib/episodePlaces';
import type { Track } from '@/lib/player';
import { supabase } from '../supabase';
import { LIST_GRACE_MS } from './useDecisions';

// Escuchar (escuchar.md): the programmes the agents this person sees publish, with their episodes and where
// the person is in each. Decisiones lists them below Bandejas; a programme's page plays them. Kept, so both show
// them at once (cache.ts), and one list for every screen: what changes it changes them all.

const keyOf = (orgId: string) => `programs:${orgId}`;

type Change = (programs: Program[]) => Program[];

/** Renames and deletions the next read may not know: a read already begun may be from before them, so each read takes them too. */
const pending = new Set<Change>();
const withPending: Change = (programs) => [...pending].reduce((all, change) => change(all), programs);

/** The lists read since the app started: where an episode's place goes, on screen or not. */
const keysRead = new Set<string>();

/** Brings a kept list up to date, on every screen that shows it, without reading it again. */
function change(key: string, by: Change): void {
  const kept = peekCache<Program[]>(key);
  if (!kept) return;
  const next = by(kept);
  if (next.length !== kept.length || next.some((p, i) => p !== kept[i])) writeCache(key, next);
}

// How far each episode gets while it plays, heard to the end included, without reading them again.
followPlaces((bring) => keysRead.forEach((key) => change(key, bring)));

async function readPrograms(orgId: string): Promise<Program[]> {
  keysRead.add(keyOf(orgId));
  const withPlaces = readingPlaces();
  const list = await withTimeout(LIST_GRACE_MS, listPrograms(supabase, orgId));
  return withPending(withPlaces(list));
}

const named = (programId: string, name: string): Change => (all) => all.map((p) => (p.id === programId ? { ...p, name } : p));
const without = (episodeId: string): Change => (all) =>
  all
    .map((p) => (p.episodes.some((e) => e.id === episodeId) ? { ...p, episodes: p.episodes.filter((e) => e.id !== episodeId) } : p))
    // A programme without an episode isn't listed, as in the database.
    .filter((p) => p.episodes.length > 0);

/** The organisation's programmes with an episode, with a reload, renaming and deleting. */
export function usePrograms(orgId: string | null) {
  const key = orgId ? keyOf(orgId) : null;
  const read = useCallback(() => readPrograms(orgId!), [orgId]);
  const { data: programs, loading, error, reload } = useCached<Program[]>(key, orgId ? read : null, []);
  /** Why the last rename or deletion was refused, until the next one. */
  const [refused, setRefused] = useState<{ key: string; text: string } | null>(null);

  /** The database has it: a read begun before still takes the change, and the next one brings it. */
  const caughtUp = useCallback(
    async (at: string, stored: Change) => {
      await readsSettled(at);
      pending.delete(stored);
      await reload();
    },
    [reload],
  );

  /** Renames a programme; the error said when the database says no. */
  const rename = useCallback(
    async (programId: string, name: string): Promise<boolean> => {
      if (!key) return false;
      setRefused(null);
      const before = peekCache<Program[]>(key)?.find((p) => p.id === programId)?.name;
      // On screen at once (AGENTS.md, «It feels instant»).
      const renamed = named(programId, name);
      pending.add(renamed);
      change(key, renamed);
      try {
        await renameProgram(supabase, programId, name);
      } catch (e) {
        // Refused: the stored name comes back, and why is said.
        pending.delete(renamed);
        if (before !== undefined) change(key, (all) => withPending(named(programId, before)(all)));
        setRefused({ key, text: describeError(e).text });
        void reload();
        return false;
      }
      void caughtUp(key, renamed);
      return true;
    },
    [key, reload, caughtUp],
  );

  /** Deletes an episode, gone once the database has done it, as it can't be undone; the error said when it says no. */
  const remove = useCallback(
    async (episodeId: string): Promise<boolean> => {
      if (!key) return false;
      setRefused(null);
      try {
        await deleteEpisode(supabase, episodeId);
      } catch (e) {
        setRefused({ key, text: describeError(e).text });
        return false;
      }
      const gone = without(episodeId);
      pending.add(gone);
      change(key, gone);
      void caughtUp(key, gone);
      return true;
    },
    [key, caughtUp],
  );

  return { programs, loading, error: (refused?.key === key ? refused?.text : null) ?? error, reload, rename, remove };
}

/** An episode as the app's player plays it: in `lang` if it has it, from where the person left it. */
export function episodeTrack(program: Program, episode: Episode, lang: string | null): Track {
  const audio = audioIn(episode, lang);
  // The same place in either language, as the player's language switch does: the episode says the same in both.
  const startAt = episode.progress && !episode.progress.heard ? episode.progress.positionMs / 1000 : 0;
  const agent = program.agent?.name ?? null;
  return {
    path: audio.path,
    title: numberedTitle(episode),
    subtitle: agent ? `${program.name} · ${agent}` : program.name,
    coverPath: program.cover,
    coverColour: personColour(program.agentId),
    durationMs: audio.durationMs,
    episode: {
      id: episode.id,
      programId: program.id,
      programName: program.name,
      agentId: program.agentId,
      number: episode.number,
      title: episode.title,
      publishedOn: episode.publishedOn,
      audios: episode.audios,
      lang: audio.lang,
      scriptPath: episode.scriptPath,
      decisionRecordId: episode.decisionRecordId,
      startAt,
    },
  };
}
