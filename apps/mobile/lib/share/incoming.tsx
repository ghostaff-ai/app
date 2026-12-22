import { CHAT_FILE_TYPES, MAX_CHAT_FILE_BYTES } from '@ghostaff/shared';
import { router } from 'expo-router';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type Shared, shareIntent } from '@/modules/share-intent';
import { readyPhoto, type ReadyFile } from '../attach';

// «Compartir» → Ghostaff on Android (share-sheet.md, Android; Álvaro, 2026-12-21: it opens the
// app). What arrives is held here until the person is in and picks where it goes (compartir.tsx),
// then it waits in that chat's box, as what the clip picks does (AttachedFiles): nothing is sent without
// «Enviar». A photo is shrunk as the clip shrinks one; what a chat doesn't take is named, not sent.

/** One share, ready for a chat. `to`: the agent picked for it, once picked. */
export interface IncomingShare {
  id: number;
  text: string;
  files: ReadyFile[];
  /** Names of what was shared but can't go: a kind the chat doesn't take, or over 25 MB. */
  refused: string[];
  to: string | null;
}

/** What says which of the shared things can't go, and why. */
export function refusedLine(names: string[]): string {
  return `No va: ${names.join(', ')}. Solo fotos, vídeos, PDF y documentos de hasta 25 MB.`;
}

/** Photos the clip would shrink; any other image (a GIF) goes as it is. */
const SHRUNK = /^image\/(jpeg|png|webp|heic)$/;

/** Turns what the phone handed over into files a chat sends, and names what it can't. */
export async function readyShared(shared: Shared): Promise<Pick<IncomingShare, 'text' | 'files' | 'refused'>> {
  const files: ReadyFile[] = [];
  const refused: string[] = [];
  for (const f of shared.files) {
    const mediaType = f.mediaType.split(';')[0]!.trim().toLowerCase();
    // A photo is shrunk first, and the chat checks its size after (useMessageActions' show).
    const shrunk = SHRUNK.test(mediaType);
    if (!CHAT_FILE_TYPES.test(mediaType) || (!shrunk && f.size > MAX_CHAT_FILE_BYTES)) {
      refused.push(f.name);
      continue;
    }
    if (shrunk) files.push(await readyPhoto(f.uri, files.length));
    else files.push({ data: await (await fetch(f.uri)).blob(), mediaType, name: f.name, uri: f.uri });
  }
  return { text: shared.text.trim(), files, refused: [...refused, ...shared.refused] };
}

interface IncomingShareValue {
  share: IncomingShare | null;
  /** The chat picked for it: that chat shows it. */
  sendTo: (agentId: string) => void;
  clear: () => void;
  /** Reading what was shared failed. */
  error: string | null;
  errorId: number | null;
}

const IncomingShareContext = createContext<IncomingShareValue | null>(null);

export const SHARE_FAILED = 'No se ha podido leer lo que has compartido. Prueba otra vez.';

export function IncomingShareProvider({ children }: { children: ReactNode }) {
  const [share, setShare] = useState<IncomingShare | null>(null);
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  // Every share and every failure gets its own number: «Enviar a» opens once for each.
  const count = useRef(0);
  useEffect(() => {
    if (!shareIntent) return;
    const module = shareIntent;
    let alive = true;
    // Only the newest share counts: one that arrives while another is read replaces it.
    let latest = 0;
    const take = async () => {
      const mine = ++latest;
      const current = () => alive && mine === latest;
      try {
        const shared = await module.take();
        if (!shared || !current()) return;
        const ready = await readyShared(shared);
        if (!current()) return;
        setError(null);
        setShare({ id: ++count.current, ...ready, to: null });
      } catch (e) {
        if (!current()) return;
        console.warn('share.read.failed', e instanceof Error ? e.name : typeof e);
        setShare(null);
        setError({ id: ++count.current, text: SHARE_FAILED });
      }
    };
    void take();
    const sub = module.addListener('onShare', () => void take());
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  const sendTo = useCallback((agentId: string) => setShare((s) => (s ? { ...s, to: agentId } : s)), []);
  const clear = useCallback(() => {
    setShare(null);
    setError(null);
  }, []);
  const value = useMemo(() => ({ share, sendTo, clear, error: error?.text ?? null, errorId: error?.id ?? null }), [share, sendTo, clear, error]);
  return <IncomingShareContext.Provider value={value}>{children}</IncomingShareContext.Provider>;
}

export function useIncomingShare(): IncomingShareValue {
  const value = useContext(IncomingShareContext);
  if (!value) throw new Error('useIncomingShare outside IncomingShareProvider');
  return value;
}

/** Opens «Enviar a» for each new share (or its error), once the person is past the way in. */
export function useOpenShare(ready: boolean): void {
  const { share, errorId } = useIncomingShare();
  const opened = useRef<number | null>(null);
  const key = share && !share.to ? share.id : errorId;
  useEffect(() => {
    if (!ready || key === null || opened.current === key) return;
    opened.current = key;
    // Already open for an earlier share: it shows this one instead of opening a second.
    router.navigate('/compartir');
  }, [ready, key]);
}
