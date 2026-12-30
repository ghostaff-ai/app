// The browser's windows while a person drives it. A page may open another («Entrar con Google») and close it when it is
// done: the person must see the new one, then go back to the one that opened it. This keeps which windows are open, who
// opened each and the DevTools session of the ones shown; streamer.ts decides which one the phone sees.

import type { Cdp } from './cdp';

/** A window attached to. Its session is a flat one of the runner's own connection, beside Playwright's. */
export interface Tab {
  readonly id: string;
  readonly sessionId: string;
  /** A call in the window. Rejects with `TabClosed` if it closes first: Chromium then never answers. */
  call<T = unknown>(method: string, params?: object): Promise<T>;
}

export class TabClosed extends Error {
  constructor() {
    super('the window closed');
    this.name = 'TabClosed';
  }
}

export interface Tabs {
  /** The window the agent was in when it asked: the newest. */
  readonly first: Tab;
  /** Attaches to a window, once; rejects with `TabClosed` when it is no longer open. */
  attach(id: string): Promise<Tab>;
  /** Every window attached to and still open. */
  attached(): Tab[];
  /** Whether a page opened this window since the person took over, and there is another to go back to. */
  isPopup(tab: Tab): boolean;
  /** Where the person goes when `id` closes: the window that opened it, else the newest; null when none is left. */
  backFrom(id: string): Promise<string | null>;
  /** Stops following the windows. The attached ones stay so. */
  stop(): Promise<void>;
}

interface TargetInfo {
  targetId: string;
  type: string;
  /** Set for a page that is not a window of its own, such as one being prerendered. */
  subtype?: string;
  openerId?: string;
}

export async function followTabs(cdp: Cdp, on: { opened(id: string): void; closed(tab: Tab): void }): Promise<Tabs> {
  const [newest, ...others] = await cdp.pages();
  if (!newest) throw new Error('no open tab to stream');

  const open = new Set([newest, ...others].map((p) => p.id));
  const popups = new Set<string>();
  const openers = new Map<string, string>();
  const tabs = new Map<string, { tab: Tab; close(): void }>();

  const attach = async (id: string): Promise<Tab> => {
    const known = tabs.get(id);
    if (known) return known.tab;
    if (!open.has(id)) throw new TabClosed();
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: id, flatten: true });
    if (!open.has(id)) throw new TabClosed();
    let close = () => {};
    const closed = new Promise<never>((_, reject) => (close = () => reject(new TabClosed())));
    closed.catch(() => {});
    const tab: Tab = { id, sessionId, call: (method, params = {}) => Promise.race([cdp.send(method, params, sessionId), closed]) };
    tabs.set(id, { tab, close });
    return tab;
  };

  const first = await attach(newest.id);

  const offs = [
    cdp.on('Target.targetCreated', ({ targetInfo }: { targetInfo: TargetInfo }) => {
      const { targetId: id, type, subtype, openerId } = targetInfo;
      if (type !== 'page' || subtype) return;
      if (openerId) openers.set(id, openerId);
      // Following starts by naming the windows already open.
      if (open.has(id)) return;
      open.add(id);
      popups.add(id);
      on.opened(id);
    }),
    cdp.on('Target.targetDestroyed', ({ targetId }: { targetId: string }) => {
      open.delete(targetId);
      const gone = tabs.get(targetId);
      if (!gone) return;
      tabs.delete(targetId);
      gone.close();
      on.closed(gone.tab);
    }),
  ];
  await cdp.send('Target.setDiscoverTargets', { discover: true });

  return {
    first,
    attach,
    attached: () => [...tabs.values()].map((t) => t.tab),
    isPopup: (tab) => popups.has(tab.id) && open.size > 1,
    async backFrom(id) {
      const opener = openers.get(id);
      if (opener && open.has(opener)) return opener;
      return (await cdp.pages()).find((p) => open.has(p.id))?.id ?? null;
    },
    async stop() {
      for (const off of offs) off();
      await cdp.send('Target.setDiscoverTargets', { discover: false });
    },
  };
}
