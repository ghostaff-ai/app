import { audioIn, describeError, type Episode, numberedTitle, type Program, withTimeout } from '@ghostaff/shared';
import { deleteEpisode, listPrograms, renameProgram } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { personColour } from '@/lib/chat';
import { followPlaces, readingPlaces } from '@/lib/episodePlaces';
import type { Track } from '@/lib/player';
import { supabase } from '../supabase';
import { LIST_GRACE_MS } from './useDecisions';

// Escuchar (escuchar.md): the programmes the agents this person sees publish, with their episodes and where
// the person is in each. Decisiones lists them below Bandejas; a programme's page plays them.

/** The organisation's programmes with an episode, with a reload, renaming and deleting. */
export function usePrograms(orgId: string | null) {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Only the latest read sets state: one for an organisation left behind, or overtaken, is dropped.
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    if (!orgId) {
      setPrograms([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const withPlaces = readingPlaces();
    try {
      const list = await withTimeout(LIST_GRACE_MS, listPrograms(supabase, orgId));
      if (mine !== seq.current) return;
      setPrograms(withPlaces(list));
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(describeError(e).text);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // How far each episode gets while it plays, heard to the end included, without reading them again.
  useEffect(() => followPlaces(setPrograms), []);

  /** Renames a programme; the error said when the database says no. */
  const rename = useCallback(
    async (programId: string, name: string): Promise<boolean> => {
      // On screen at once (AGENTS.md, «It feels instant»); a read already on its way is from before it.
      seq.current++;
      setPrograms((all) => all.map((p) => (p.id === programId ? { ...p, name } : p)));
      try {
        await renameProgram(supabase, programId, name);
        await reload();
        return true;
      } catch (e) {
        // Refused: the stored name comes back, and why is said.
        setError(describeError(e).text);
        void reload();
        return false;
      }
    },
    [reload],
  );

  /** Deletes an episode; the error said when the database says no. */
  const remove = useCallback(
    async (episodeId: string): Promise<boolean> => {
      try {
        await deleteEpisode(supabase, episodeId);
        await reload();
        return true;
      } catch (e) {
        setError(describeError(e).text);
        return false;
      }
    },
    [reload],
  );

  return { programs, loading, error, reload, rename, remove };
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
