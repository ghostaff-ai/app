import { type AgentDraft, describeError } from '@ghostaff/shared';
import { abandonAgentDraft, getAgentDraft, listOpenAgentDrafts, subscribeToAgentDraft } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';

/**
 * The draft of an agent being created (agent-builder.md), live: the main agent writes it while it
 * talks, and the card above the conversation follows. `draft` is undefined until read, null when
 * it isn't there (or isn't the person's to see).
 */
export function useAgentDraft(draftId: string | null) {
  const [draft, setDraft] = useState<AgentDraft | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const reloader = useRef<() => void>(() => {});

  useEffect(() => {
    setDraft(undefined);
    setError(null);
    if (!draftId) return;
    let alive = true;
    const load = () =>
      getAgentDraft(supabase, draftId)
        .then((d) => alive && setDraft(d))
        .catch((e: unknown) => {
          if (!alive) return;
          setError(describeError(e).text);
          setDraft((d) => d ?? null);
        });
    // Read now for the first paint, and again each time the subscription is live, for what changed meanwhile.
    const stop = subscribeToAgentDraft(supabase, draftId, (d) => alive && setDraft(d), () => void load());
    reloader.current = () => void load();
    void load();
    return () => {
      alive = false;
      reloader.current = () => {};
      stop();
    };
  }, [draftId]);

  // A change made while the subscription was still joining is never sent: Realtime reports the channel
  // live before the database feeds it. The screen reads again when the main agent finishes a reply.
  const reload = useCallback(() => reloader.current(), []);

  return { draft, error, reload };
}

/** The drafts left half made in the organisation, for Equipo's quiet rows. Owners only: anyone else reads none. */
export function useOpenDrafts(orgId: string | null, owner: boolean) {
  const [items, setItems] = useState<AgentDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(orgId);
  current.current = orgId;

  const reload = useCallback(async () => {
    if (!orgId || !owner) return;
    try {
      const got = await listOpenAgentDrafts(supabase, orgId);
      if (current.current === orgId) setItems(got);
    } catch (e) {
      if (current.current === orgId) setError(describeError(e).text);
    }
  }, [orgId, owner]);

  useEffect(() => {
    setItems([]);
    setError(null);
    void reload();
  }, [reload]);

  const discard = useCallback(
    async (draftId: string) => {
      setError(null);
      try {
        await abandonAgentDraft(supabase, draftId);
        setItems((list) => list.filter((d) => d.id !== draftId));
      } catch (e) {
        setError(describeError(e).text);
      }
    },
    [],
  );

  return { items, error, reload, discard };
}
