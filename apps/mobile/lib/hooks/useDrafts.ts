import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { loadDraft } from '@/lib/drafts';

/**
 * The drafts of these chats (drafts.ts), for a list of chats to say «Borrador: …» instead of the last
 * line, as WhatsApp does. Read again each time the screen comes back into view, so a draft written in a
 * chat just left shows at once. Only chats with a draft are in the map.
 */
export function useDrafts(keys: string[]): ReadonlyMap<string, string> {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(new Map());
  const joined = keys.join('\n');
  useFocusEffect(
    useCallback(() => {
      let live = true;
      const wanted = joined ? joined.split('\n') : [];
      void Promise.all(wanted.map(async (k) => [k, await loadDraft(k)] as const)).then((found) => {
        if (live) setDrafts(new Map(found.filter(([, text]) => text.trim())));
      });
      return () => {
        live = false;
      };
    }, [joined]),
  );
  return drafts;
}
