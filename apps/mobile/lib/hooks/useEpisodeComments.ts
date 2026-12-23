import { describeError, type EpisodeComment } from '@ghostaff/shared';
import { addEpisodeComment, askTaggedAgents, deleteEpisodeComment, listEpisodeComments, subscribeToEpisodeComments } from '@ghostaff/shared/services';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEngine } from '@/lib/hooks/useConnections';
import { supabase } from '@/lib/supabase';

// The comments on the episode in the full player (escuchar.md, decision 8), live while it is open. What a person
// writes or deletes shows at once (AGENTS.md, «It feels instant»); refused, it goes back and says why.

/** `next` in the list, unless what is there is later: an answer finished, or a comment deleted, is not undone by an older copy. */
export function putComment(list: EpisodeComment[], next: EpisodeComment): EpisodeComment[] {
  const i = list.findIndex((c) => c.id === next.id);
  if (i < 0) return [...list, next];
  const was = list[i]!;
  if ((was.deletedAt && !next.deletedAt) || (was.state !== 'working' && next.state === 'working')) return list;
  return list.map((c, j) => (j === i ? next : c));
}

export interface NewComment {
  body: string;
  atMs: number | null;
  lang: string | null;
  parentId: string | null;
}

/** `open`: the player is up; closed, nothing is read nor listened to. */
export function useEpisodeComments(episodeId: string, open: boolean, me: { id: string; name: string } | null) {
  const engine = useEngine();
  const [comments, setComments] = useState<EpisodeComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Written here and not stored yet: a list read meanwhile doesn't have them.
  const sending = useRef(new Map<string, EpisodeComment>()).current;
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const list = await listEpisodeComments(supabase, episodeId);
      if (mine !== seq.current) return;
      setComments([...sending.values()].reduce(putComment, list));
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(describeError(e).text);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [episodeId, sending]);

  useEffect(() => {
    if (!open) return;
    void reload();
    const stop = subscribeToEpisodeComments(supabase, episodeId, (c) => setComments((all) => putComment(all, c)), () => void reload());
    return () => {
      seq.current++;
      stop();
    };
  }, [episodeId, open, reload]);

  /** Writes a comment and asks the agents it tags; rejects, with the comment gone from the list, when it isn't kept. */
  const add = useCallback(
    async (c: NewComment): Promise<void> => {
      if (!me) throw new Error('not signed in');
      const id = Crypto.randomUUID();
      const shown: EpisodeComment = {
        id,
        episodeId,
        authorKind: 'person',
        authorId: me.id,
        authorName: me.name,
        ...c,
        answers: null,
        state: 'done',
        createdAt: new Date().toISOString(),
        deletedAt: null,
      };
      sending.set(id, shown);
      setComments((all) => putComment(all, shown));
      let kept: EpisodeComment[];
      try {
        kept = await addEpisodeComment(supabase, { id, episodeId, ...c });
      } catch (e) {
        sending.delete(id);
        setComments((all) => all.filter((x) => x.id !== id));
        throw e;
      }
      sending.delete(id);
      setComments((all) => kept.reduce(putComment, all));
      if (kept.some((k) => k.state === 'working') && engine) {
        // Its answers come live. Not reached now, the engine finds them by itself within a minute or two.
        askTaggedAgents(engine, id).catch((e: unknown) => console.warn('[comments] agents not asked', e));
      }
    },
    [engine, episodeId, me, sending],
  );

  const remove = useCallback(
    async (id: string): Promise<void> => {
      const deletedAt = new Date().toISOString();
      setComments((all) => all.map((c) => (c.id === id ? { ...c, body: '', atMs: null, deletedAt } : c)));
      try {
        await deleteEpisodeComment(supabase, id);
        setError(null);
      } catch (e) {
        await reload();
        setError(`No se ha borrado. ${describeError(e).text}`);
      }
    },
    [reload],
  );

  return { comments, loading, error, reload, add, remove };
}
