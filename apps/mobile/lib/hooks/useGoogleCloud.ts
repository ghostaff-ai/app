import { describeError, type GoogleNeed, type GoogleResource } from '@ghostaff/shared';
import { addGoogleResource, checkGoogleCloud, getCloudAccount, getGoogleCloud, removeGoogleResource, setGoogleProject } from '@ghostaff/shared/services';
import { useCallback, useEffect, useState } from 'react';
import { useCached } from '../cache';
import { supabase } from '../supabase';
import { useEngine } from './useConnections';

interface GoogleCloud {
  project: string | null;
  resources: GoogleResource[];
}

/** The organisation's Google Cloud (customer-cloud-access.md, «App, data»): what its agents need there, and what Google says of it. */
export function useGoogleCloud(orgId: string | null) {
  const engine = useEngine();
  const fetch = useCallback(() => getGoogleCloud(supabase, orgId!), [orgId]);
  const { data, loading, error: unread, reload } = useCached<GoogleCloud | null>(orgId ? `google:${orgId}` : null, orgId ? fetch : null, null);
  /** The projects its account sees, known only after a check. */
  const [projects, setProjects] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** How many Google said nothing about in the last check. */
  const [unsure, setUnsure] = useState(0);
  // The project just chosen, until it is stored.
  const [choosing, setChoosing] = useState<string | null>(null);

  useEffect(() => {
    setProjects(null);
    setUnsure(0);
    setError(null);
  }, [orgId]);

  /** Runs a change and reads it all again; whether it went well. */
  const change = useCallback(
    async (run: () => Promise<unknown>): Promise<boolean> => {
      setError(null);
      try {
        await run();
        await reload();
        return true;
      } catch (e) {
        setError(describeError(e).text);
        return false;
      }
    },
    [reload],
  );

  const chosen = data?.project ?? null;
  const check = useCallback(async () => {
    if (!engine || !orgId) return;
    setChecking(true);
    await change(async () => {
      const got = await checkGoogleCloud(engine, orgId);
      setProjects(got.projects);
      setUnsure(got.unsure);
      // The first it was let into, until an owner says another (decision 8).
      if (!chosen && got.projects[0]) await setGoogleProject(supabase, orgId, got.projects[0]);
    });
    setChecking(false);
  }, [engine, orgId, chosen, change]);

  const chooseProject = useCallback(
    async (project: string) => {
      setChoosing(project);
      await change(() => setGoogleProject(supabase, orgId!, project));
      setChoosing(null);
    },
    [orgId, change],
  );
  const add = useCallback((resource: string, needs: GoogleNeed) => change(() => addGoogleResource(supabase, orgId!, { resource, needs })), [orgId, change]);
  const remove = useCallback((id: string) => change(() => removeGoogleResource(supabase, id)), [change]);

  return { project: choosing ?? chosen, resources: data?.resources ?? [], known: !!data, loading, unread, reload, projects, checking, check, unsure, chooseProject, add, remove, error };
}

/** The address an owner grants to: the organisation's account, or an agent's own. Made the first time it is asked for. */
export function useCloudAddress(orgId: string | null, agentId?: string) {
  const engine = useEngine();
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!engine || !orgId) return;
    let current = true;
    setEmail(null);
    setError(null);
    getCloudAccount(engine, orgId, agentId)
      .then((a) => current && setEmail(a.email))
      .catch((e) => current && setError(`No hemos podido preparar la cuenta de Google Cloud. ${describeError(e).text}`));
    return () => {
      current = false;
    };
  }, [engine, orgId, agentId]);
  return { email, error };
}
