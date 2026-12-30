// `necesito_persona`: the agent asks its person to take over its browser tab (docs/plans/ready/browser-live-view.md,
// «The agent asks»). Served by the runner on the `ghostaff` MCP server (accountTools.ts) to a run with a browser, and
// answered here, as root: the engine opens the hand-off (apps/engine/src/handoffs.ts) and pushes the person; the desk
// (handoffDesk.ts) takes the tab from Playwright; the runner joins the hand-off's channel (relay.ts) and streams the tab
// (streamer.ts); it polls the engine every 5 s, saying whether the person touched it since, until the person is done,
// gives up or runs out of time. The call blocks all along: a blocked call costs the agent no tokens.
// Nothing of the motivo, the relay token, a frame or a keystroke is printed here; the token goes to the run's redact list.

import { motivoWithoutTags } from '@ghostaff/shared';
import type { LocalTool } from './accountTools';
import type { Cdp } from './cdp';
import type { HandoffDesk } from './handoffDesk';
import type { AskEngine } from './pastRuns';
import type { joinRelay, RelayLink } from './relay';
import type { startStreamer, Streamer } from './streamer';

export const HANDOFF_TOOL = 'necesito_persona';

const MAX_MOTIVO = 200;
const MAX_QUE_HACER = 500;
const POLL_MS = 5_000;
/** How long taking the tab waits for a browser call already running to finish (plan's call). */
const HOLD_WAIT_MS = 30_000;
/**
 * The longest a hand-off lives: 10 minutes to open, 30 of control, 1 of margin (the relay token's end). Past it the
 * runner stops waiting on its own, should the engine never say the hand-off ended.
 */
const MAX_HANDOFF_MS = 41 * 60_000;
/**
 * How long the agent's side may wait for the call, past the longest hand-off, so the person's time runs out first. It is
 * the server's `timeout` in the run's MCP config (browser.ts), which both sides read: our harness (harness/mcp.ts, else 15
 * minutes) and Claude Code, whose limit on a silent call to an HTTP server is 5 minutes whatever `MCP_TOOL_TIMEOUT` says.
 */
export const HANDOFF_CALL_MS = MAX_HANDOFF_MS + 4 * 60_000;
/** How long reading the tab's URL and title may take: a page that hangs must not keep the outcome from the agent. */
const PAGE_WAIT_MS = 2_000;
/**
 * How long the run's end waits for an open hand-off to wind down (the stream's bounded stop, the engine's close).
 * Past it the run goes on ending; the engine's tick expires a hand-off whose run stopped polling.
 */
const CLOSE_WAIT_MS = 30_000;

/**
 * The first sentence is the engine's prompt line for a run with a browser (HANDOFF_LINE, apps/engine/src/runner.ts),
 * kept as a copy: the runner does not depend on the engine. Change both together.
 */
const DESCRIPTION =
  'Si una página te pide iniciar sesión, un código que no puedes leer o un CAPTCHA, llama a `mcp__ghostaff__necesito_persona` con un `motivo` de una línea para la persona ' +
  '(«Inicia sesión en Mercor para enviar tu candidatura»). ' +
  `\`motivo\`: hasta ${MAX_MOTIVO} caracteres. \`que_hacer\` (opcional, hasta ${MAX_QUE_HACER}): qué quiere decir que ha terminado. ` +
  'Espera a que la persona termine y devuelve `hecho`, `cancelado` (con un `motivo` si lo da) o `caducado`, con la URL y el título de la página.';

const INPUT_SCHEMA = {
  type: 'object',
  properties: {
    motivo: { type: 'string', minLength: 1, maxLength: MAX_MOTIVO, description: 'Una línea para la persona: qué tiene que hacer y para qué.' },
    que_hacer: { type: 'string', maxLength: MAX_QUE_HACER, description: 'Opcional: qué quiere decir que ha terminado.' },
  },
  required: ['motivo'],
  additionalProperties: false,
};

type Ended = { status: 'done' | 'cancelled' | 'expired'; reason: string | null };
type Relay = Parameters<typeof joinRelay>[0];

export interface HandoffToolDeps {
  /** The engine, under this run and with its nonce (main.ts). */
  ask: AskEngine;
  desk: HandoffDesk;
  /** The runner's own DevTools connection to the run's Chromium. */
  cdp: Cdp;
  join: typeof joinRelay;
  stream: typeof startStreamer;
  pollMs?: number;
  /** Gets the relay token before anything could print it: the run's redact list. */
  onSecret(value: string): void;
  /** A failure that does not end the call (a poll, the relay, stopping the stream); never holds the motivo or the token. */
  onError(e: unknown): void;
}

/** The open hand-off's way to stop waiting: `wake` polls at once (the phone said `end`), `closing` stops for good. */
interface Waiter {
  closing: boolean;
  wake(): void;
  sleep(ms: number): Promise<void>;
}

function waiter(): Waiter {
  let woken = false;
  let resolveSleep: (() => void) | null = null;
  return {
    closing: false,
    wake() {
      woken = true;
      resolveSleep?.();
    },
    sleep(ms) {
      if (woken) {
        woken = false;
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          resolveSleep = null;
          woken = false;
          resolve();
        };
        const timer = setTimeout(done, ms);
        resolveSleep = done;
      });
    },
  };
}

/** The tool, and `close`, for the run's end: it ends a hand-off still open (closed at the engine) and refuses new ones. */
export function necesitoPersona(deps: HandoffToolDeps): LocalTool & { close(): Promise<void> } {
  const { ask, desk, cdp, join, stream, onSecret, onError } = deps;
  const pollMs = deps.pollMs ?? POLL_MS;
  let open: { waiter: Waiter; done: Promise<unknown> } | null = null;
  let closed = false;

  /** The tab's URL and title now: the streamed one, else the newest. A failure is reported, never the outcome lost. */
  const pageNow = async (streamer: Streamer | null): Promise<{ url: string; title: string }> => {
    try {
      const read = async () => {
        if (streamer) return streamer.page();
        const [tab] = await cdp.pages();
        return { url: tab?.url ?? '', title: tab?.title ?? '' };
      };
      return await within(read(), PAGE_WAIT_MS, 'reading the tab');
    } catch (e) {
      onError(e);
      return { url: '', title: '' };
    }
  };

  const answer = async (resultado: 'hecho' | 'cancelado' | 'caducado', motivo: string | null, streamer: Streamer | null) => {
    const { url, title } = await pageNow(streamer);
    return { content: JSON.stringify({ resultado, ...(motivo ? { motivo } : {}), url, titulo: title }), isError: false };
  };

  /** The hand-off's status at the engine, null while it is still open; `active` says the person touched it since. */
  const poll = async (id: string, active: boolean): Promise<Ended | null> => {
    const r = await ask(`/handoffs/${encodeURIComponent(id)}`, { active });
    if (!r.ok) throw new Error(`the engine refused a hand-off poll: ${r.status}`);
    const polled = readPoll(await r.json());
    return polled.status === 'waiting' || polled.status === 'live' ? null : (polled as Ended);
  };

  /** Polls until the engine says the hand-off ended; null when the run closes it or it outlives MAX_HANDOFF_MS. */
  const waitForEnd = async (id: string, streamer: Streamer, w: Waiter): Promise<Ended | null> => {
    const startedAt = Date.now();
    let inputPolled: number | null = null;
    while (!w.closing && Date.now() - startedAt < MAX_HANDOFF_MS) {
      await w.sleep(pollMs);
      if (w.closing) return null;
      const lastInput = streamer.lastInputAt();
      try {
        const ended = await poll(id, lastInput !== null && lastInput !== inputPolled);
        inputPolled = lastInput;
        if (ended) return ended;
      } catch (e) {
        onError(e);
      }
    }
    return null;
  };

  /** The agent's answer for how the hand-off ended: hecho, cancelado (with the person's reason) or caducado. */
  const outcome = (ended: Ended, streamer: Streamer | null) =>
    ended.status === 'done' ? answer('hecho', null, streamer) : ended.status === 'cancelled' ? answer('cancelado', ended.reason, streamer) : answer('caducado', null, streamer);

  const handOff = async (asked: { motivo: string; que_hacer?: string }, w: Waiter) => {
    const r = await ask('/handoffs', asked);
    if (!r.ok) throw new Error(`the engine refused to open a hand-off: ${r.status}`);
    const opened = readOpened(await r.json());
    if ('refused' in opened) return answer('cancelado', opened.refused, null);
    onSecret(opened.relay.token);

    let link: RelayLink | null = null;
    let streamer: Streamer | null = null;
    let ended: Ended | null = null;
    try {
      try {
        await desk.hold(HOLD_WAIT_MS);
        link = await join(opened.relay, (kind) => onError(new Error(`hand-off relay: ${kind}`)));
        link.on('end', () => w.wake());
        streamer = await stream(cdp, link, {
          onError: (what, e) => onError(new Error(`hand-off stream: ${what} failed: ${e instanceof Error ? e.message : String(e)}`)),
        });
      } catch (e) {
        // The hand-off is open and the person pushed: the agent gets one of its three outcomes, never a failure that
        // invites it to ask again. The person may have ended it already (the relay refuses a channel once it isn't
        // open); otherwise it is closed below and the agent told why.
        onError(e);
        ended = await poll(opened.handoff, false).catch((pollFailed: unknown) => {
          onError(pollFailed);
          return null;
        });
        return await (ended ? outcome(ended, streamer) : answer('cancelado', 'no se pudo abrir el navegador', streamer));
      }
      ended = await waitForEnd(opened.handoff, streamer, w);
      return await (ended ? outcome(ended, streamer) : answer('caducado', null, streamer));
    } finally {
      // The tab goes back to the agent only once the phone's emulation is undone; a step that fails skips none after it.
      await streamer?.stop().catch(onError);
      await link?.close().catch(onError);
      desk.release();
      if (!ended) {
        await ask(`/handoffs/${encodeURIComponent(opened.handoff)}/close`, {})
          .then((res) => {
            if (!res.ok) throw new Error(`the engine refused to close a hand-off: ${res.status}`);
          })
          .catch(onError);
      }
    }
  };

  return {
    spec: { name: HANDOFF_TOOL, description: DESCRIPTION, input_schema: INPUT_SCHEMA },
    async run(input) {
      const asked = readInput(input);
      if (typeof asked === 'string') return { content: asked, isError: true };
      if (closed) return answer('cancelado', 'la ejecución está terminando', null);
      if (open) return answer('cancelado', 'ya hay una petición abierta', null);
      const w = waiter();
      const done = handOff(asked, w);
      const mine = { waiter: w, done };
      open = mine;
      try {
        return await done;
      } finally {
        if (open === mine) open = null;
      }
    },
    async close() {
      closed = true;
      const now = open;
      if (!now) return;
      now.waiter.closing = true;
      now.waiter.wake();
      // The call's own failure is the call's to report; only giving up on it is reported here.
      await within(now.done.catch(() => {}), CLOSE_WAIT_MS, 'closing the hand-off').catch(onError);
    },
  };
}

/** The agent's input, checked as the engine will (handoffs.ts): the motivo and what «done» means, trimmed; or why not. */
function readInput(input: unknown): { motivo: string; que_hacer?: string } | string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const motivo = typeof i.motivo === 'string' ? motivoWithoutTags(i.motivo) : '';
  if (motivo.length < 1 || motivo.length > MAX_MOTIVO) return `El \`motivo\` es una línea de 1 a ${MAX_MOTIVO} caracteres.`;
  if (i.que_hacer !== undefined && i.que_hacer !== null && typeof i.que_hacer !== 'string') return 'El `que_hacer` es un texto.';
  const queHacer = typeof i.que_hacer === 'string' ? i.que_hacer.trim() : '';
  if (queHacer.length > MAX_QUE_HACER) return `El \`que_hacer\` tiene como mucho ${MAX_QUE_HACER} caracteres.`;
  return { motivo, ...(queHacer ? { que_hacer: queHacer } : {}) };
}

/** `work`, or a rejection naming `what` once `ms` have passed without it settling. */
function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer within ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** The engine's answer to opening: the hand-off and its channel, or why it was refused. */
function readOpened(body: unknown): { refused: string } | { handoff: string; relay: Relay } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.outcome === 'cancelado' && isText(b.reason)) return { refused: b.reason };
  const relay = (b.relay ?? {}) as Record<string, unknown>;
  if (isText(b.handoff) && isText(relay.url) && isText(relay.apikey) && isText(relay.token) && isText(relay.topic)) {
    return { handoff: b.handoff, relay: { url: relay.url, apikey: relay.apikey, token: relay.token, topic: relay.topic } };
  }
  throw new Error('the engine answered a hand-off this runner cannot read');
}

const STATUSES = new Set(['waiting', 'live', 'done', 'cancelled', 'expired']);

function readPoll(body: unknown): { status: string; reason: string | null } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.status !== 'string' || !STATUSES.has(b.status)) throw new Error('the engine answered a hand-off poll this runner cannot read');
  return { status: b.status, reason: isText(b.reason) ? b.reason : null };
}
