// How the engine and the runner log (apps/engine/src/log.ts, apps/runner/src/log.ts). Every line
// is one JSON object Cloud Run hands to Cloud Logging as a structured entry: `severity` sets the
// level, `message` is the event's name and the rest are its attributes. Ported from Órdago's
// functions/src/shared/observability.ts (`log.*`), with no tracing and no hashing of ids: an org
// or run id is ours, not a person's.
//
// Event names are `<service>.<domain>.<subsystem?>.<action>.<outcome>`, lowerCamel parts, e.g.
// `engine.tick.routines.failed`, `runner.report.send.failed`, `engine.request.failed`.
//
// A thrown value goes under `error` and is described here, once: its name, its message and stack
// with every secret-shaped string blanked by `redact()`, and its cause. Where even a redacted
// message could carry a secret no pattern knows (a password a person typed, a vault value), pass
// `nameOnly(e)` instead: only the error's name is logged.

type Severity = 'INFO' | 'WARNING' | 'ERROR';
export type LogAttrs = Record<string, unknown>;

const MAX_MESSAGE = 500;
const MAX_STACK_LINES = 12;

const looksLikeToken = (s: string): boolean => {
  if (s.length < 20 || !/[0-9]/.test(s) || !/[a-zA-Z]/.test(s)) return false;
  // Entropy tells a random token from a long identifier made of words.
  const counts = new Map<string, number>();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let entropy = 0;
  for (const n of counts.values()) entropy -= (n / s.length) * Math.log2(n / s.length);
  return entropy >= 3.5;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Blanks the secrets a log line could carry: tokens, bearer strings, keys, credentials in URLs, emails. */
export function redact(text: string): string {
  if (!text) return text;
  return (
    text
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '<private-key>')
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 <token>')
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '<jwt>')
      .replace(/\b(sk-ant-[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[A-Za-z0-9_-]{30,}|ya29\.[A-Za-z0-9._-]+|xox[abprs]-[A-Za-z0-9-]+|glpat-[A-Za-z0-9_-]{16,})/g, '<secret>')
      .replace(/([?&#](?:access_token|refresh_token|id_token|token|key|api_key|apikey|code|client_secret|secret|password|sig|signature)=)[^&#\s"']+/gi, '$1<redacted>')
      .replace(/("(?:access_token|refresh_token|id_token|token|api_key|apiKey|client_secret|secret|password|privateKey|private_key)"\s*:\s*")[^"]*"/g, '$1<redacted>"')
      .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1<credentials>@')
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
      .replace(/[A-Za-z0-9_-]{20,}/g, (s) => (!UUID.test(s) && looksLikeToken(s) ? '<token>' : s))
  );
}

const NAME_ONLY = Symbol('nameOnly');

/** The error's name and nothing else: for a value whose message could quote a secret no pattern catches. */
export function nameOnly(e: unknown): { [NAME_ONLY]: true; name: string } {
  return { [NAME_ONLY]: true, name: e instanceof Error ? e.name : typeof e };
}

export interface ErrorInfo {
  name: string;
  message?: string;
  code?: string;
  stack?: string;
  cause?: { name: string; message?: string; code?: string };
}

const clip = (s: string) => (s.length > MAX_MESSAGE ? `${s.slice(0, MAX_MESSAGE)}…` : s);

type Clean = (text: string) => string;

function shallow(e: unknown, clean: Clean): Omit<ErrorInfo, 'stack' | 'cause'> {
  if (e instanceof Error) {
    const code = (e as { code?: unknown }).code;
    return { name: e.name, message: clip(clean(e.message)), ...(typeof code === 'string' ? { code } : {}) };
  }
  if (e && typeof e === 'object') {
    // Supabase and fetch errors arrive as plain objects: their message and code, never their details.
    const o = e as { name?: unknown; message?: unknown; code?: unknown };
    return {
      name: typeof o.name === 'string' ? o.name : 'object',
      ...(typeof o.message === 'string' ? { message: clip(clean(o.message)) } : {}),
      ...(typeof o.code === 'string' ? { code: o.code } : {}),
    };
  }
  if (typeof e === 'string') return { name: 'string', message: clip(clean(e)) };
  return { name: typeof e };
}

/** A thrown value as a log attribute, every free text redacted (and passed through `clean` first). */
export function describeError(e: unknown, clean: Clean = redact): ErrorInfo {
  if (e && typeof e === 'object' && NAME_ONLY in e) return { name: (e as unknown as { name: string }).name };
  const info: ErrorInfo = shallow(e, clean);
  if (e instanceof Error) {
    // Cleaned whole before it is cut, so a secret across the cut still matches; its first line repeats the message.
    if (e.stack) info.stack = clean(e.stack).split('\n').slice(0, MAX_STACK_LINES).map(clip).join('\n');
    // fetch puts the real reason behind its «fetch failed» here.
    if (e.cause !== undefined) info.cause = shallow(e.cause, clean);
  }
  return info;
}

export interface LogOptions {
  /** Attributes every line carries, under the line's own (the runner's run id). */
  base?: LogAttrs;
  /** Blanks what only the caller knows is secret (the runner's held keys), before the patterns of `redact`. */
  hide?: (text: string) => string;
}

export interface Log {
  info: (event: string, attrs?: LogAttrs) => void;
  warn: (event: string, attrs?: LogAttrs) => void;
  error: (event: string, attrs?: LogAttrs) => void;
}

export function createLog({ base, hide }: LogOptions = {}): Log {
  // Exact secrets first: a pattern could blank part of one and leave the rest unmatched.
  const clean: Clean = hide ? (text) => redact(hide(text)) : redact;

  function attrsOf(attrs: LogAttrs): LogAttrs {
    const out: LogAttrs = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined) continue;
      if (k === 'error') out.error = describeError(v, clean);
      else out[k] = typeof v === 'string' ? clean(v) : v;
    }
    return out;
  }

  function write(severity: Severity, event: string, attrs?: LogAttrs): void {
    let line: string;
    try {
      line = JSON.stringify({ severity, message: event, ...attrsOf({ ...base, ...attrs }) });
    } catch {
      line = JSON.stringify({ severity, message: event, logError: 'attributes not serialisable' });
    }
    // Cloud Run: stdout for INFO, stderr for the rest; the severity field is what Cloud Logging reads.
    if (severity === 'INFO') console.info(line);
    else if (severity === 'WARNING') console.warn(line);
    else console.error(line);
  }

  return {
    info: (event, attrs) => write('INFO', event, attrs),
    warn: (event, attrs) => write('WARNING', event, attrs),
    error: (event, attrs) => write('ERROR', event, attrs),
  };
}
