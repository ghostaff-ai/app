import { type ControlMessage, type FocusMessage, type HelloMessage, MAX_TEXT_INPUT } from '@ghostaff/shared';
import { endHandoff, type Handoff, joinHandoff, openHandoffRelay, readHandoff } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FingerInput } from '../navegador/gestures';
import { supabase } from '../supabase';

// The phone's side of a browser hand-off (browser-live-view.md): join the row, stream the tab over its relay while
// it is open, and end it. Frames live in this hook's state only while the screen is up; nothing typed is kept here
// (it goes straight to the relay), and nothing of either is logged.

/** How often the row is read again: it ends elsewhere too (the runner, the tick), and its deadline moves. */
const POLL_MS = 5_000;
/** How long the runner has to answer a pasted link before it is said not to have opened: a broadcast may be lost. */
const LINK_ANSWER_MS = 8_000;
/** How long the page's room must stay the same before the tab is sized to it: the keyboard slides, a step per frame. */
const RESIZE_SETTLE_MS = 150;

export type HandoffState =
  | { kind: 'opening' }
  /** No row: it isn't this person's (another member, another organisation, a forwarded link). */
  | { kind: 'notYours' }
  /** Joining failed and the row couldn't say why: most likely the network. */
  | { kind: 'failed' }
  | { kind: 'live'; handoff: Handoff }
  | { kind: 'over'; handoff: Handoff };

/** The newest frame drawn, as a data URI the Image takes. */
export interface ShownFrame {
  seq: number;
  uri: string;
  /** The page it shows, in CSS pixels: another height than the screen's while the keyboard opens or closes. */
  width: number;
  height: number;
  /** It shows a window the page opened, which the person may close. */
  popup: boolean;
}

/** A link the person pasted: on its way, being opened, refused (not of a site open there), or never answered. */
export type PastedLink = 'sending' | 'opened' | 'refused' | 'lost';

type Key = 'Enter' | 'Backspace' | 'Tab';

const isOpen = (h: Handoff) => h.status === 'waiting' || h.status === 'live';

/**
 * Whether it can still be joined: open, and within its time to open (`waiting`) or its control (`live`). One past
 * them is over though the tick has not closed it yet: joining it again would only be refused again.
 */
const joinable = (h: Handoff, now: number) =>
  h.status === 'waiting' ? Date.parse(h.openBy) >= now : h.status === 'live' && h.controlUntil !== null && Date.parse(h.controlUntil) >= now;

/** `text` in pieces the runner accepts (at most MAX_TEXT_INPUT UTF-16 units), never splitting a character. */
export function textPieces(text: string): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const ch of text) {
    if (piece.length + ch.length > MAX_TEXT_INPUT) {
      pieces.push(piece);
      piece = '';
    }
    piece += ch;
  }
  if (piece) pieces.push(piece);
  return pieces;
}

export function useHandoff(id: string) {
  const [state, setState] = useState<HandoffState>({ kind: 'opening' });
  const [attempt, setAttempt] = useState(0);
  // The page's area on the phone, in CSS pixels: the runner sizes the tab to it, and again when the keyboard takes part.
  const [screen, setScreenNow] = useState<HelloMessage | null>(null);
  const [frame, setFrame] = useState<ShownFrame | null>(null);
  // A new object per message, so the same focus twice (two fields in a row) still raises the keyboard.
  const [focus, setFocus] = useState<FocusMessage | null>(null);
  // The page's `<select>` or date field the person tapped, until they answer it.
  const [control, setControl] = useState<ControlMessage | null>(null);
  const [link, setLink] = useState<PastedLink | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const relay = useRef<ReturnType<typeof openHandoffRelay> | null>(null);

  // Join on mount (and on «Reintentar»); when refused, the row says whether it is over or not theirs.
  useEffect(() => {
    let current = true;
    setState({ kind: 'opening' });
    void (async () => {
      try {
        const joined = await joinHandoff(supabase, id);
        if (current) setState({ kind: 'live', handoff: joined });
      } catch {
        try {
          const row = await readHandoff(supabase, id);
          if (!current) return;
          setState(!row ? { kind: 'notYours' } : joinable(row, Date.now()) ? { kind: 'failed' } : { kind: 'over', handoff: row });
        } catch {
          if (current) setState({ kind: 'failed' });
        }
      }
    })();
    return () => {
      current = false;
    };
  }, [id, attempt]);

  const live = state.kind === 'live';

  // While live, the row is read every 5 s: how long is left, and whether it ended without this phone.
  useEffect(() => {
    if (!live) return;
    let current = true;
    const timer = setInterval(() => {
      readHandoff(supabase, id).then(
        (row) => {
          if (!current) return;
          if (!row) setState({ kind: 'notYours' });
          else if (!isOpen(row)) setState({ kind: 'over', handoff: row });
          else setState((s) => (s.kind === 'live' && s.handoff.controlUntil === row.controlUntil ? s : { kind: 'live', handoff: row }));
        },
        () => {
          // The next read tries again.
        },
      );
    }, POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [id, live]);

  const measured = screen !== null;
  // The relay, once joined and the screen is known. The service says hello on every (re)subscribe by itself.
  useEffect(() => {
    if (!live || !measured) return;
    const opened = openHandoffRelay(supabase, id, {
      frame: (f) => {
        setReconnecting(false);
        setFrame((prev) => (prev && prev.seq >= f.seq ? prev : { seq: f.seq, uri: `data:image/jpeg;base64,${f.jpeg}`, width: f.width, height: f.height, popup: f.popup === true }));
      },
      focus: (f) => setFocus({ editable: f.editable === true, password: f.password === true }),
      control: setControl,
      link: (l) => {
        setLink(l.opened === true ? 'opened' : 'refused');
        // The page left has no field to raise the keyboard for.
        if (l.opened === true) setFocus(null);
      },
      trouble: () => setReconnecting(true),
    });
    let left = false;
    relay.current = {
      ...opened,
      leave: () => {
        if (left) return;
        left = true;
        opened.leave();
      },
    };
    const mine = relay.current;
    return () => {
      mine.leave();
      if (relay.current === mine) relay.current = null;
      setFrame(null);
      setFocus(null);
      setControl(null);
      setLink(null);
      setReconnecting(false);
    };
  }, [id, live, measured]);

  useEffect(() => {
    if (live && screen) relay.current?.hello(screen);
  }, [id, live, screen]);

  // Each frame drawn tells the runner, which never has more than two unseen.
  useEffect(() => {
    if (frame) relay.current?.seen(frame.seq);
  }, [frame]);

  // Another window has other fields: the control of the one before has nothing to answer.
  const popup = frame?.popup === true;
  useEffect(() => setControl(null), [popup]);

  useEffect(() => {
    if (link !== 'sending') return;
    const timer = setTimeout(() => setLink('lost'), LINK_ANSWER_MS);
    return () => clearTimeout(timer);
  }, [link]);

  const resize = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resize.current), []);
  const setScreen = useCallback((v: HelloMessage) => {
    if (v.width < 1 || v.height < 1) return;
    clearTimeout(resize.current);
    resize.current = setTimeout(
      () => setScreenNow((prev) => (prev && prev.width === v.width && prev.height === v.height && prev.dpr === v.dpr ? prev : v)),
      RESIZE_SETTLE_MS,
    );
    // The first is waited for by nothing: the page opens at once.
    setScreenNow((prev) => prev ?? v);
  }, []);

  /** A touch on the page, kept inside it: the runner drops a point outside the tab. */
  const touch = useCallback(
    (g: FingerInput) => {
      const r = relay.current;
      if (!r || !screen) return;
      if (g.kind === 'up') return r.input(g);
      const x = Math.min(Math.max(g.x, 0), screen.width - 1);
      const y = Math.min(Math.max(g.y, 0), screen.height - 1);
      r.input({ kind: g.kind, x, y });
    },
    [screen],
  );

  const type = useCallback((text: string) => {
    for (const piece of textPieces(text)) relay.current?.input({ kind: 'text', text: piece });
  }, []);

  const key = useCallback((k: Key) => relay.current?.input({ kind: 'key', key: k }), []);

  /** What the person picked in the page's `<select>`, or wrote in its date field; nothing when they cancel. */
  const answerControl = useCallback(
    (answer: { options: number[] } | { value: string } | null) => {
      if (!control) return;
      if (answer) relay.current?.input('options' in answer ? { kind: 'choose', control: control.id, ...answer } : { kind: 'fill', control: control.id, ...answer });
      setControl(null);
    },
    [control],
  );

  const closeWindow = useCallback(() => relay.current?.input({ kind: 'close' }), []);

  /** The person is about to paste a link: how the one before went is no longer said. */
  const forgetLink = useCallback(() => setLink(null), []);

  /** Opens in the agent's browser a link the person pasted; `link` says how it went. */
  const openLink = useCallback((url: string) => {
    setLink('sending');
    relay.current?.input({ kind: 'open', url });
  }, []);

  /** «Listo» or «No puedo»: the row first, then the runner hears `end` and the phone leaves. Throws when refused. */
  const finish = useCallback(
    async (o: { done: boolean; reason?: string }) => {
      const ended = await endHandoff(supabase, id, o);
      relay.current?.end();
      relay.current?.leave();
      setState({ kind: 'over', handoff: ended });
    },
    [id],
  );

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { state, screen, setScreen, frame, focus, control, link, reconnecting, touch, type, key, answerControl, closeWindow, forgetLink, openLink, finish, retry };
}
