import { describeError } from '@ghostaff/shared';
import type { RecordEntry } from '@ghostaff/shared';
import {
  chatWith,
  isMainAgent,
  keyKnowledge,
  type KeyKnowledge,
  type LearnedEntry,
  listAgentMemories,
  listMemories,
  listRecordFolder,
  type MemoryEntry,
  type MemoryNote,
  type MemorySource,
  readAgentMemory,
  readMemory,
  readRecordFile,
  type RecordFile,
  type RecordSummary,
  recentLearning,
  recordSummary,
} from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { useAgents } from './useAgents';
import { letAgentAnswer } from './useChat';
import { useEngine } from './useConnections';

// The memory's stores, read from the record's copy (`record_files`): the organisation's (business-brain.md), which
// every member sees, and each agent's own (agent-context.md PR 2), which whoever may see the agent
// sees. Row-level security decides who reads; owners' corrections go through the engine
// (editMemoryNote, MemoryNoteView).

export type { MemorySource };

/** What `load` gives for `key`, reloaded when the key changes; `empty` while there is no key. A load that answers after the key moved on is dropped. */
function useLoaded<T>(key: string | null, load: () => Promise<T>, empty: T) {
  const [value, setValue] = useState<T>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(key);
  current.current = key;
  // `load` and `empty` follow `key`: a new key is a new store or file, so `key` alone reloads.
  const reload = useCallback(async () => {
    if (!key) {
      setValue(empty);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const loaded = await load();
      if (current.current !== key) return;
      setValue(loaded);
      setError(null);
    } catch (e) {
      if (current.current === key) setError(describeError(e).text);
    } finally {
      if (current.current === key) setLoading(false);
    }
  }, [key]);
  useEffect(() => void reload(), [reload]);
  return { value, loading, error, reload };
}

const keyOf = (source: MemorySource | null) => (!source ? null : 'orgId' in source ? `org:${source.orgId}` : `agent:${source.agentId}`);

/** A store's files, the latest changed first. */
export function useMemories(source: MemorySource | null) {
  const { value, ...rest } = useLoaded<MemoryEntry[]>(
    keyOf(source),
    () => (source && 'orgId' in source ? listMemories(supabase, source.orgId) : listAgentMemories(supabase, (source as { agentId: string }).agentId)),
    [],
  );
  return { notes: value, ...rest };
}

/** One file of a store; `note` is null once loaded when it isn't there. */
export function useMemory(source: MemorySource | null, path: string | null) {
  const key = keyOf(source);
  const { value, ...rest } = useLoaded<MemoryNote | null>(
    key && path ? `${key}:${path}` : null,
    () => (source && 'orgId' in source ? readMemory(supabase, source.orgId, path!) : readAgentMemory(supabase, (source as { agentId: string }).agentId, path!)),
    null,
  );
  return { note: value, ...rest };
}

/** «Cerebro»'s home (agent-memory.md decisions 9–11): how much the record holds and what the memory learned last. */
export function useCerebro(orgId: string | null) {
  const { value, ...rest } = useLoaded<{ summary: RecordSummary; learned: LearnedEntry[] } | null>(
    orgId ? `cerebro:${orgId}` : null,
    async () => {
      const [summary, learned] = await Promise.all([recordSummary(supabase, orgId!), recentLearning(supabase, orgId!)]);
      return { summary, learned };
    },
    null,
  );
  return { home: value, ...rest };
}

/**
 * «Lo que aún no sabe» on Cerebro's home (agent-memory.md decision 18): the main agent's list of what the team should
 * know; `knowledge` is null once loaded when it hasn't made it yet. Apart from the home, so failing to read it costs
 * only its section.
 */
export function useKeyKnowledge(orgId: string | null) {
  const { value, ...rest } = useLoaded<KeyKnowledge | null>(orgId ? `keys:${orgId}` : null, () => keyKnowledge(supabase, orgId!), null);
  return { knowledge: value, ...rest };
}

/**
 * «Pregunta» on Cerebro's home (agent-memory.md decision 17): the question goes to the main agent's chat, which answers
 * from the record with the files it comes from (recordSources.ts). `ask` gives the agent's id, to open its chat, or null.
 */
export function useAskCerebro(orgId: string | null) {
  const engine = useEngine();
  const { items: agents, loading } = useAgents(orgId);
  const main = agents.find(isMainAgent) ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = useCallback(
    async (question: string): Promise<string | null> => {
      const body = question.trim();
      if (!body || !main) return null;
      setBusy(true);
      setError(null);
      try {
        const m = await chatWith(supabase, main.id, body);
        if (engine) letAgentAnswer(engine, m.threadId, setError);
        return main.id;
      } catch (e) {
        setError(describeError(e).text);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [main, engine],
  );
  return { main, loading, ask, busy, error };
}

/** A folder of the whole record ('' for its root, else ending in '/'), read-only. */
export function useRecordFolder(orgId: string | null, folder: string | null) {
  const { value, ...rest } = useLoaded<RecordEntry[]>(orgId && folder !== null ? `folder:${orgId}:${folder}` : null, () => listRecordFolder(supabase, orgId!, folder!), []);
  return { entries: value, ...rest };
}

/** One file of the whole record; `file` is null once loaded when it isn't there. */
export function useRecordFile(orgId: string | null, path: string | null) {
  const { value, ...rest } = useLoaded<RecordFile | null>(orgId && path ? `file:${orgId}:${path}` : null, () => readRecordFile(supabase, orgId!, path!), null);
  return { file: value, ...rest };
}

/** «26 nov 2026», in Madrid: when a file last changed. */
export function memoryDay(iso: string): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid' }).format(new Date(iso));
}
