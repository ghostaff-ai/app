import { describeError, type EpisodeComment } from '@ghostaff/shared';
import { addEpisodeComment, askTaggedAgents, deleteEpisodeComment, listEpisodeComments, subscribeToEpisodeComments } from '@ghostaff/shared/services';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useEngine } from '@/lib/hooks/useConnections';
import { supabase } from '@/lib/supabase';

// The comments on the episode in the full player (escuchar.md, decision 8), live while it is open. What a person
// writes or deletes shows at once (AGENTS.md, «It feels instant»), over the list the server gave: refused, a comment
// stays there with why and a way to send it again, and a deleted one comes back.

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

/** Written here and not known to be stored; `error`, why it couldn't be. */
interface Unsent {
  comment: EpisodeComment;
  error: string | null;
}

// One for the app, not the player's: a comment that fails once another episode is up is still there on coming back.
let unsent: ReadonlyMap<string, Unsent> = new Map();
const listeners = new Set<() => void>();
function setUnsent(id: string, next: Unsent | null) {
  const map = new Map(unsent);
  if (next) map.set(id, next);
  else map.delete(id);
  unsent = map;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const asDeleted = (c: EpisodeComment, deletedAt: string): EpisodeComment => ({ ...c, body: '', atMs: null, deletedAt });

/** `open`: the player is up; closed, nothing is read nor listened to. */
export function useEpisodeComments(episodeId: string, open: boolean, me: { id: string; name: string } | null) {
  const engine = useEngine();
  const [stored, setStored] = useState<EpisodeComment[]>([]);
  const [deleting, setDeleting] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const waiting = useSyncExternalStore(subscribe, () => unsent, () => unsent);
  const storedNow = useRef(stored);
  storedNow.current = stored;
  const seq = useRef(0);
  // What came since the list being read was asked for: that list may not have it.
  const since = useRef<EpisodeComment[]>([]);

  const put = useCallback((list: EpisodeComment[]) => {
    since.current.push(...list);
    setStored((all) => list.reduce(putComment, all));
  }, []);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    since.current = [];
    try {
      const list = await listEpisodeComments(supabase, episodeId);
      if (mine !== seq.current) return;
      setStored(since.current.reduce(putComment, list));
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(describeError(e).text);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [episodeId]);

  useEffect(() => {
    if (!open) return;
    void reload();
    const stop = subscribeToEpisodeComments(supabase, episodeId, (c) => put([c]), () => void reload());
    return () => {
      seq.current++;
      stop();
    };
  }, [episodeId, open, put, reload]);

  const post = useCallback(
    async (comment: EpisodeComment): Promise<void> => {
      const { id, body, atMs, lang, parentId } = comment;
      setUnsent(id, { comment, error: null });
      let kept: EpisodeComment[];
      try {
        kept = await addEpisodeComment(supabase, { id, episodeId, body, atMs, lang, parentId });
      } catch (e) {
        setUnsent(id, { comment, error: describeError(e).text });
        return;
      }
      put(kept);
      setUnsent(id, null);
      if (kept.some((k) => k.state === 'working') && engine) {
        // Its answers come live. Not reached now, the engine finds them by itself within a minute or two.
        askTaggedAgents(engine, id).catch((e: unknown) => console.warn('[comments] agents not asked', e));
      }
    },
    [engine, episodeId, put],
  );

  /** Writes a comment and asks the agents it tags; its id. */
  const add = useCallback(
    (c: NewComment): string => {
      if (!me) throw new Error('not signed in');
      const shown = { authorKind: 'person', authorId: me.id, authorName: me.name, answers: null, state: 'done', createdAt: new Date().toISOString(), deletedAt: null } as const;
      const id = Crypto.randomUUID();
      void post({ id, episodeId, ...shown, ...c });
      return id;
    },
    [episodeId, me, post],
  );

  /** Sends again one that failed, under the same id: if it did arrive, it is not written twice. */
  const resend = useCallback(
    (id: string): void => {
      const failed = unsent.get(id);
      if (failed?.error) void post(failed.comment);
    },
    [post],
  );

  const remove = useCallback(
    async (id: string): Promise<void> => {
      // One that never got there only goes from here.
      if (unsent.has(id)) return setUnsent(id, null);
      const deletedAt = new Date().toISOString();
      setDeleting((all) => ({ ...all, [id]: deletedAt }));
      try {
        await deleteEpisodeComment(supabase, id);
        const gone = (c: EpisodeComment) => (c.id === id ? asDeleted(c, deletedAt) : c);
        since.current.push(...storedNow.current.filter((c) => c.id === id).map(gone));
        setStored((all) => all.map(gone));
        setError(null);
      } catch (e) {
        setError(`No se ha borrado. ${describeError(e).text}`);
      } finally {
        setDeleting(({ [id]: _, ...rest }) => rest);
      }
    },
    [],
  );
  const mine = me?.id;
  const { comments, sending } = useMemo(() => {
    const pending = [...waiting.values()].filter((u) => u.comment.episodeId === episodeId && u.comment.authorId === mine && !stored.some((c) => c.id === u.comment.id));
    return {
      comments: [...stored.map((c) => (deleting[c.id] ? asDeleted(c, deleting[c.id]!) : c)), ...pending.map((u) => u.comment)],
      sending: new Map(pending.map((u) => [u.comment.id, u.error])),
    };
  }, [stored, deleting, waiting, episodeId, mine]);

  /** `sending`: those not stored yet, each with why it couldn't be, or null while it is on its way. */
  return { comments, sending, loading, error, reload, add, resend, remove };
}
