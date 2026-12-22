import { type ChatMark, markOf } from '@ghostaff/shared';
import { listChatMarks } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

// The signed-in person's pins, unread marks and silences on Equipo's chats (chat-like-whatsapp.md,
// 2026-12-12). Extras on top of the list: on an error the list keeps its usual order, and `failed` says so.

export function useChatMarks(orgId: string | null) {
  const [marks, setMarks] = useState<ChatMark[]>([]);
  const [failed, setFailed] = useState(false);
  // Only the newest request's answer is kept: an older one, or another organisation's, is dropped.
  const latest = useRef(0);
  const currentOrg = useRef(orgId);
  currentOrg.current = orgId;

  useEffect(() => {
    latest.current += 1;
    setMarks([]);
    setFailed(false);
  }, [orgId]);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    if (!orgId) return;
    try {
      const next = await listChatMarks(supabase, orgId);
      if (request !== latest.current || orgId !== currentOrg.current) return;
      setMarks(next);
      setFailed(false);
    } catch {
      if (request === latest.current && orgId === currentOrg.current) setFailed(true);
    }
  }, [orgId]);

  /**
   * Changes one chat's marks on screen at once (AGENTS.md, «It feels instant»), before the database has them; a
   * request already on its way is from before this and is dropped. If saving fails, `reload` puts back what is stored.
   */
  const change = useCallback((agentId: string | null, patch: Partial<Omit<ChatMark, 'agentId'>>) => {
    latest.current += 1;
    setMarks((all) => [...all.filter((m) => m.agentId !== agentId), { ...markOf(all, agentId), ...patch }]);
  }, []);

  return { marks, failed, reload, change };
}
