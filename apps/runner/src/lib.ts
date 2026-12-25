// The pure parts of Ghostaff's agent runner (main.ts), apart so they can be
// tested: what Claude Code is run with, what its last message was, which
// decisions the agent opened, and what the engine is told at the end. Ported
// from ghostaff-ai/agents' arranque/arrancar.py, not copied.

import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { MCP_SERVER_NAME } from './accountTools';
import type { AiKey } from './claudeProxy';
import { type HeldKeys, isKeyMaker, type KeyMaker } from './keyProxy';
import { isOpenAiModel } from '@ghostaff/harness';
import { isWebSpec, type WebSpec } from './web';

/** What the engine gives a run, once (apps/engine/src/runner.ts, RunSpec). */
export interface RunSpec {
  run: string;
  slug: string;
  prompt: string;
  model: string;
  tools: string[];
  maxTurns: number;
  /**
   * The record: cloned from `cloneUrl` (GitHub, or our record store on the VPC) with `token` as the
   * password of `username`. The token is new for this run (never cached or shared); renew it at `expiresAt`.
   */
  record: {
    repo: string;
    cloneUrl: string;
    username: string;
    token: string;
    expiresAt: string;
    /**
     * The agent sees only these paths of the record, in a view root builds for it (sparse.ts), and holds no
     * credential for it: root replays its commits at the end. Absent or null: the whole record, as before.
     */
    paths?: string[] | null;
    /** With `paths`: what of them the agent may change; a commit that changes anything else is not pushed. */
    writes?: string[] | null;
  };
  /**
   * The other repos the agent may use, each cloned into `~/repos/<dir>` with its own token (read-only unless
   * `write`): GitHub only. Absent from an engine older than them: none.
   */
  repos?: RepoAccess[];
  author: { name: string; email: string };
  /** The organisation's Claude subscription, for a run on Claude Code. A run has this or `ai`, never both. */
  claudeToken?: string;
  /** The organisation's own AI key, for a run on our own harness (src/harness). Absent from an engine older than it. */
  ai?: AiKey;
  decisionsDir: string;
  /**
   * The organisation's Google Cloud: a one-hour token as its own service account, and the project
   * `gcloud` and `bq` default to (null: none). Absent or null when the organisation has no account.
   */
  google?: GoogleAccess | null;
  /**
   * The organisation's secrets the agent's row names, as variables of Claude Code. Absent from an engine
   * older than them: none.
   */
  secrets?: SecretVar[];
  /**
   * A run paused at its subscription's limit and started again, with its state saved (resume.ts): fetch it
   * and carry on the conversation with `prompt`. Absent or null: start with `prompt` above.
   */
  resume?: { prompt: string } | null;
  /**
   * The run has tools of the engine's (accountTools.ts): its organisation's connected accounts' and `esperar`. List
   * them at POST /runs/:id/tools and serve them to Claude Code. Absent from an engine older than them: none.
   */
  accountTools?: boolean;
  /** Serve Claude Code a headless browser (browser.ts). Absent from an engine older than it: none. */
  browser?: boolean;
  /** Serve Claude Code an Android phone (emulator.ts). Absent from an engine older than it: none. */
  emulator?: boolean;
  /** The conversation's files, to fetch at POST /runs/:id/files into ~/adjuntos/ (attachments.ts). Absent from an engine older than it: none. */
  files?: { path: string; name: string }[];
  /** On our own harness: it may search the web, within these limits (web.ts). Absent from an engine older than it: no search. */
  web?: WebSpec | null;
}

/**
 * One of the organisation's secrets: Claude Code gets `value` as the variable `env`, or a stand-in for it when it says
 * its `maker` or is written as one's (keyProxy.ts). Any other, of a maker Ghostaff doesn't know, goes as it is.
 */
export interface SecretVar {
  env: string;
  value: string;
  maker?: KeyMaker;
}

export interface RepoAccess {
  repo: string;
  dir: string;
  cloneUrl: string;
  write: boolean;
  /** May push to `main` and `beta` too (guard.ts). Absent from an engine older than it: no. */
  main?: boolean;
  /** Handles its pull requests with `gh` (gh.mjs), or only reads them without `write`, with this same token. Absent from an engine older than it: no. */
  prs?: boolean;
  token: string;
  /** When to ask the engine for another (POST /runs/:id/repo-token). */
  expiresAt: string;
}

export interface GoogleAccess {
  account: string;
  project: string | null;
  token: string;
  /** When to ask the engine for another (POST /runs/:id/google-token). */
  expiresAt: string;
}

/** The report the engine takes at POST /runs/report. */
export interface Report {
  run: string;
  nonce: string;
  ok: boolean;
  text: string | null;
  noteworthy: boolean;
  decisions: { id: string; question: string }[];
  /** What this execution used, sub-agents included (usage.ts), for the account's card in Ghostaff. */
  usage?: unknown;
  /** What its web searches used (web.ts), apart from `usage`: another model's tokens, and searches charged one by one. */
  web?: { model: string; searches: number; usage: unknown };
  /** The last `rate_limit_info` Claude Code reported: the subscription's 5-hour and weekly limits. */
  rateLimit?: unknown;
  /** Anthropic refused the subscription (accountRefused): the engine moves the run to the next one. */
  refused?: boolean;
  model?: string;
  /** How the run ended (its `result` event): turns, and the subtype (success, error_max_turns…). */
  turns?: number;
  ending?: string;
  /** It left work behind (leftWork), even with nothing to tell: Ghostaff keeps filling spare use with it. */
  pushedWork?: boolean;
  /** Of that, a commit reached a repo it writes (leftWork `code`), not only a file in the record. */
  pushedCode?: boolean;
}

/** What a scheduled run's last message is when there is nothing to tell. */
export const NOTHING_NEW = 'SIN NOVEDAD';

const isRepo = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s);
const isName = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(s);
/** A git URL with nothing in it a shell or git could read as an option: GitHub over HTTPS, or our record store. */
const isCloneUrl = (s: unknown): s is string =>
  typeof s === 'string' &&
  (/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\.git$/.test(s) || /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/records\/[a-z0-9-]+\.git$/.test(s));
const isGitUser = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(s);
/** A Google Cloud project id, as Google allows them. */
const isProject = (s: unknown): s is string => typeof s === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(s);
const isServiceAccount = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(s);
/** A token that can go in a file as one line: no whitespace, nothing a shell would read. */
const isAccessToken = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9._~+/=-]{20,4096}$/.test(s);

/** A folder name under ~/repos: one path segment, nothing git or a shell reads as an option. */
const isDir = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(s) && s !== '..';

function isRepos(r: unknown): boolean {
  if (r === undefined) return true;
  if (!Array.isArray(r) || r.length > 10) return false;
  const dirs = new Set<string>();
  return r.every((x: Record<string, unknown>) => {
    const ok =
      x !== null && typeof x === 'object' &&
      isRepo(x.repo) && x.cloneUrl === `https://github.com/${x.repo}.git` &&
      isDir(x.dir) && !dirs.has(x.dir.toLowerCase()) &&
      typeof x.write === 'boolean' &&
      (x.main === undefined || (typeof x.main === 'boolean' && (x.write || !x.main))) &&
      (x.prs === undefined || typeof x.prs === 'boolean') &&
      typeof x.token === 'string' && x.token.length > 0 &&
      typeof x.expiresAt === 'string' && !Number.isNaN(Date.parse(x.expiresAt));
    if (ok) dirs.add((x.dir as string).toLowerCase());
    return ok;
  });
}

/** Variables the runner sets itself (GHOSTAFF_RUNS too), or that change how a shell, Claude Code, gcloud, git, node or the loader behave. */
const RESERVED_ENV = new Set(['HOME', 'PATH', 'LANG', 'USER', 'SHELL', 'PWD', 'TMPDIR', 'BASH_ENV', 'ENV', 'IFS']);
const RESERVED_ENV_PREFIX = /^(CLAUDE_|ANTHROPIC_|CLOUDSDK_|GOOGLE_|GHOSTAFF_|GIT_|LD_|NODE_|SSH_)/;

/**
 * Whether a secret may become this variable: upper case, digits and underscores, and none the runner or a tool
 * relies on. The same rule as the database's (20261127400000_agent_secrets.sql) and the engine's
 * (packages/shared/src/record/agents.ts, isSecretEnv); checked again here, where the environment is built.
 */
export const isSecretEnv = (env: unknown): env is string =>
  typeof env === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(env) && !RESERVED_ENV.has(env) && !RESERVED_ENV_PREFIX.test(env);

/**
 * A secret's value: long enough for `redact` to hide it (8 characters), with no NUL (an environment cannot
 * hold one), and at most 64 KB.
 */
const isSecretValue = (v: unknown): v is string => typeof v === 'string' && v.length >= 8 && v.length <= 65536 && !v.includes('\0');

function isSecrets(s: unknown): boolean {
  if (s === undefined) return true;
  if (!Array.isArray(s) || s.length > 20) return false;
  const envs = new Set<string>();
  return s.every((x: Record<string, unknown>) => {
    const ok = x !== null && typeof x === 'object' && isSecretEnv(x.env) && !envs.has(x.env) && isSecretValue(x.value) && (x.maker === undefined || isKeyMaker(x.maker));
    if (ok) envs.add(x.env as string);
    return ok;
  });
}

function isGoogle(g: unknown): boolean {
  if (g === undefined || g === null) return true;
  const x = g as Record<string, unknown>;
  return (
    isServiceAccount(x.account) &&
    (x.project === null || isProject(x.project)) &&
    isAccessToken(x.token) &&
    typeof x.expiresAt === 'string' && !Number.isNaN(Date.parse(x.expiresAt))
  );
}

/**
 * One record path: relative, no `..`, no `.git`, no empty segment, nothing a shell or git would read as a pattern
 * or an option. The same rule as @ghostaff/shared parseRecordPaths; a `!` in front excludes.
 */
const SAFE_PATH = /^(?!\/)(?!-)(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*(?:^|\/)\.git(?:\/|$))(?!.*\/\/)[A-Za-z0-9._\-/áéíóúñÁÉÍÓÚÑ]+$/;
const isRecordPaths = (v: unknown) =>
  v === undefined || v === null || (Array.isArray(v) && v.length > 0 && v.every((p) => typeof p === 'string' && SAFE_PATH.test(p.startsWith('!') ? p.slice(1) : p)));

/** Exactly one of a Claude subscription and an AI key, and a key of the maker of the run's model. */
function isCredential(b: Record<string, unknown>): boolean {
  if (b.ai === undefined || b.ai === null) return typeof b.claudeToken === 'string' && b.claudeToken.length > 0;
  const ai = b.ai as Partial<AiKey>;
  return (
    b.claudeToken === undefined &&
    typeof ai.key === 'string' && /^[\x21-\x7e]{8,500}$/.test(ai.key) &&
    ai.provider === (isOpenAiModel(b.model as string) ? 'openai' : 'anthropic')
  );
}

/** The spec as the engine sent it, checked: nothing in it reaches a command line unchecked. */
export function readSpec(body: unknown): RunSpec {
  const b = (body ?? {}) as Record<string, unknown>;
  const record = (b.record ?? {}) as Record<string, unknown>;
  const author = (b.author ?? {}) as Record<string, unknown>;
  const ok =
    typeof b.run === 'string' &&
    typeof b.slug === 'string' && /^[a-z][a-z0-9_-]{0,40}$/.test(b.slug) &&
    typeof b.prompt === 'string' && b.prompt.length > 0 &&
    typeof b.model === 'string' && /^[a-z0-9][a-z0-9.[\]-]{0,63}$/.test(b.model) &&
    Array.isArray(b.tools) && b.tools.every(isName) &&
    Number.isInteger(b.maxTurns) && (b.maxTurns as number) > 0 &&
    isRepo(record.repo) && isCloneUrl(record.cloneUrl) && isGitUser(record.username) &&
    typeof record.token === 'string' && record.token.length > 0 &&
    typeof record.expiresAt === 'string' && !Number.isNaN(Date.parse(record.expiresAt)) &&
    typeof author.name === 'string' && typeof author.email === 'string' &&
    isCredential(b) &&
    typeof b.decisionsDir === 'string' && /^[a-z0-9_-]+$/.test(b.decisionsDir) &&
    isRepos(b.repos) &&
    isGoogle(b.google) &&
    isSecrets(b.secrets) &&
    (b.accountTools === undefined || typeof b.accountTools === 'boolean') &&
    (b.browser === undefined || typeof b.browser === 'boolean') &&
    (b.emulator === undefined || typeof b.emulator === 'boolean') &&
    isWebSpec(b.web) &&
    isRecordPaths(record.paths) &&
    isRecordPaths(record.writes) &&
    (record.paths === undefined || record.paths === null) === (record.writes === undefined || record.writes === null) &&
    (b.resume === undefined || b.resume === null || (typeof (b.resume as { prompt?: unknown }).prompt === 'string' && (b.resume as { prompt: string }).prompt.length > 0));
  if (!ok) throw new Error('the engine sent a spec this runner cannot read');
  return b as unknown as RunSpec;
}

/**
 * What does the run's work: our own harness (src/harness) on an organisation's AI key, the unmodified Claude Code on
 * a subscription. Both take the same arguments (claudeArgs) and write the same stream-json.
 */
export const programOf = (spec: Pick<RunSpec, 'ai'>): [string, ...string[]] =>
  spec.ai ? ['/opt/runner/apps/runner/node_modules/.bin/tsx', '/opt/runner/apps/runner/src/harness/main.ts'] : ['claude'];

/**
 * `claude -p`'s arguments: the agent's model, tools and turns, never asking, every event as JSON. With
 * `mcpConfigPath`, the tools of the MCP servers it names too (the accounts', accountTools.ts; the browser, browser.ts),
 * every one of them allowed.
 */
export function claudeArgs(
  spec: Pick<RunSpec, 'model' | 'tools' | 'maxTurns'>,
  mcpConfigPath?: string | null,
  mcpServers: string[] = mcpConfigPath ? [MCP_SERVER_NAME] : [],
): string[] {
  return [
    '-p',
    '--model', spec.model,
    '--permission-mode', 'dontAsk',
    '--allowedTools', [...spec.tools, ...(mcpConfigPath ? mcpServers.map((s) => `mcp__${s}`) : [])].join(','),
    '--max-turns', String(spec.maxTurns),
    '--output-format', 'stream-json',
    '--verbose',
    ...(mcpConfigPath ? ['--mcp-config', mcpConfigPath] : []),
  ];
}

/**
 * Claude Code's limit on one MCP tool call in a run with a browser: 45 minutes, past the longest hand-off (10 to
 * open, 30 of control: the engine's open_browser_handoff), so the person's time runs out before the call does.
 */
export const BROWSER_TOOL_TIMEOUT_MS = 45 * 60_000;

/**
 * Claude Code's whole environment: its credential, its home, PATH and LANG, the organisation's Google Cloud
 * and the organisation's secrets its agent row names. Nothing of the runner's. The secrets go in first, so
 * that nothing the runner sets can be replaced by one, even past readSpec's check.
 *
 * Its credential is not the organisation's Claude subscription token: it is a placeholder of this run, and
 * Claude Code reaches Anthropic through root's proxy on 127.0.0.1, which swaps the real token in
 * (claudeProxy.ts). The agent can use the subscription through it, never read the token.
 *
 * The secrets are what keyProxy.ts leaves: a stand-in for each key whose maker Ghostaff knows, which only works through
 * root's proxy. KNOWN GAP (docs/plans/ongoing/keys-stay-out-of-runs.md): any other is here as it is, so the agent can
 * read it. The runner hides every one of them from what it prints and reports (`redact`), not from the agent.
 */
export function agentEnv(
  /** Root's proxy to Anthropic (claudeProxy.ts): its URL, and the placeholder it takes in place of the token. */
  claude: { url: string; placeholder: string },
  home: string,
  /** The organisation's Google Cloud: `gcloud` and `bq` read the token from this file, which root renews; Google's libraries ask root's server for it (googleMetadata.ts). */
  google?: { tokenFile: string; metadataHost: string; project: string | null } | null,
  /** Where `ghostaff ejecuciones` and `ghostaff leer` ask for earlier runs: the runner on 127.0.0.1 (pastRuns.ts). */
  pastRuns?: string | null,
  /** The organisation's secrets as keyProxy.ts leaves them, never the spec's own, and the way through it. */
  held: Pick<HeldKeys, 'secrets' | 'env'> = { secrets: [], env: {} },
  /** Where `gh` asks for the token of a repo whose PRs the agent handles (gh.mjs): the runner on 127.0.0.1. Never a token. */
  tokens?: string | null,
  /** The run is on our own harness (src/harness), not on Claude Code. */
  ownHarness = false,
  /**
   * The agent's slug, as `GHOSTAFF_AGENT`: an organisation's own scripts read it to refuse what no agent may do
   * alone (Órdago's `release:merge` refuses production). Reserved, so no secret can take its name.
   */
  agent: string | null = null,
  /** The run has a browser: a call to `necesito_persona` (handoff.ts) waits for a person up to 40 minutes. */
  browser = false,
): Record<string, string> {
  return {
    ...Object.fromEntries(held.secrets.filter((s) => isSecretEnv(s.env)).map((s) => [s.env, s.value])),
    ...(ownHarness
      ? { GHOSTAFF_AI_TOKEN: claude.placeholder, GHOSTAFF_AI_URL: claude.url }
      : {
          CLAUDE_CODE_OAUTH_TOKEN: claude.placeholder,
          ANTHROPIC_BASE_URL: claude.url,
          // Its private notes off: they would go with the container, and what an agent learns belongs in its memory in the record.
          CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
        }),
    HOME: home,
    PATH: '/usr/local/bin:/usr/bin:/bin',
    LANG: 'C.UTF-8',
    ...(agent ? { GHOSTAFF_AGENT: agent } : {}),
    ...(browser ? { MCP_TOOL_TIMEOUT: String(BROWSER_TOOL_TIMEOUT_MS) } : {}),
    ...(pastRuns ? { GHOSTAFF_RUNS: pastRuns } : {}),
    ...(tokens ? { GHOSTAFF_TOKENS: tokens } : {}),
    ...(google
      ? {
          CLOUDSDK_AUTH_ACCESS_TOKEN_FILE: google.tokenFile,
          CLOUDSDK_CORE_DISABLE_PROMPTS: '1',
          GCE_METADATA_HOST: google.metadataHost,
          // Python's library looks whether there is a server by its address.
          GCE_METADATA_IP: google.metadataHost,
          ...(google.project ? { CLOUDSDK_CORE_PROJECT: google.project } : {}),
        }
      : {}),
    ...held.env,
  };
}

/** git's environment as the agent's user, for the runner's own git calls (no Claude credential). */
export function gitEnv(home: string): Record<string, string> {
  return { HOME: home, PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', GIT_TERMINAL_PROMPT: '0' };
}

/**
 * The subscription's limits, from a stream-json `rate_limit_event` line; they hold no secret. The tokens are
 * usage.ts's.
 */
export function limitsOf(line: string): { rateLimit?: unknown } {
  try {
    const e = JSON.parse(line) as { type?: string; rate_limit_info?: unknown };
    if (e.type === 'rate_limit_event' && e.rate_limit_info) return { rateLimit: e.rate_limit_info };
  } catch {
    // not JSON: nothing to read
  }
  return {};
}

/** How the run ended, from the final stream-json event: its turns and its subtype, when it is a `result`. */
export function endingOf(lastLine: string): { turns?: number; ending?: string } {
  try {
    const e = JSON.parse(lastLine) as { type?: string; num_turns?: unknown; subtype?: unknown };
    if (e.type !== 'result') return {};
    return {
      ...(Number.isInteger(e.num_turns) ? { turns: e.num_turns as number } : {}),
      ...(typeof e.subtype === 'string' && /^[a-z_]{1,40}$/.test(e.subtype) ? { ending: e.subtype } : {}),
    };
  } catch {
    return {};
  }
}

/** The final stream-json event: whether it is a successful result, and what Claude said last. */
export function resultOf(lastLine: string): { ok: boolean; text: string | null } {
  try {
    const e = JSON.parse(lastLine) as { type?: string; is_error?: boolean; result?: unknown };
    const text = e.type === 'result' && typeof e.result === 'string' && e.result.trim() ? e.result.trim() : null;
    return { ok: e.type === 'result' && !e.is_error, text };
  } catch {
    return { ok: false, text: null };
  }
}

/**
 * What the agent has told people so far, after one more stream-json line. Claude Code ends with one `result` per
 * stretch: when a background command finishes after the agent's report, it wakes the agent and a second `result`
 * follows. The last report counts, but words with nothing to tell never replace one (Releaser, 2026-12-25: «SIN
 * NOVEDAD» after its beta report, whose aviso reached nobody), and an aviso stays with the report that fires it.
 */
export function reportAfter(before: string | null, line: string): string | null {
  const { ok, text } = resultOf(line);
  if (!ok || text === null) return before;
  if (before === null || endsWithNothing(before)) return text;
  if (endsWithNothing(text)) return before;
  return AVISO.test(before) && !AVISO.test(text) ? `${before}\n\n${text}` : text;
}

const AVISO = /<aviso>[^<]*<\/aviso>/i;

/** `tellsNothing` of @ghostaff/shared/services (a test holds them together), past the reason the engine takes out. */
const endsWithNothing = (text: string): boolean => /(^|\n)[`*\s]*SIN NOVEDAD[`*.\s]*$/.test(withoutReason(text));

/**
 * Whether Claude Code stopped because Anthropic refused the subscription itself (401 or 403: a revoked token, an
 * organisation that turned off Claude Code for its subscriptions), not because of the task. The engine then marks
 * the account refused and starts the run again on the next one (apps/engine/src/runResume.ts).
 */
export function accountRefused(lastLine: string): boolean {
  try {
    const e = JSON.parse(lastLine) as { type?: string; is_error?: unknown; api_error_status?: unknown; result?: unknown };
    if (e.type !== 'result' || e.is_error !== true) return false;
    if (e.api_error_status === 401 || e.api_error_status === 403) return true;
    return typeof e.result === 'string' && /oauth_not_allowed_for_organization|OAuth token has been revoked|authentication_error|permission_error/.test(e.result);
  } catch {
    return false;
  }
}

/** What the agent said, with what the runner has to add (an audio not sent, a record not pushed): its «SIN NOVEDAD» goes, as there is news now. */
export const withNotes = (said: string | null, notes: string[]): string | null => (notes.length ? [noteworthy(said) ? said : null, ...notes].filter(Boolean).join('\n\n') : said);

const withoutReason = (text: string): string => text.replace(/[`*]*<sin_trabajo>[^<]*(<\/?sin_trabajo>?)?[`*]*/gi, '');

/**
 * Whether the agent has something to tell people: anything but `SIN NOVEDAD` (in backticks or bold, too), alone or with
 * why it found nothing to do, which the engine takes out (apps/engine/src/nothingToDo.ts).
 */
export function noteworthy(text: string | null): boolean {
  return text !== null && withoutReason(text).replace(/^[`*\s]+|[`*\s]+$/g, '') !== NOTHING_NEW;
}

/**
 * The decisions this run opened: files new in the decisions folder whose
 * `propone` is the agent. A file another agent or a person added meanwhile
 * (brought in by a pull) is not this run's.
 */
export function newDecisions(
  files: { name: string; content: string }[],
  before: Set<string>,
  slug: string,
  secrets: (string | null | undefined)[] = [],
): { id: string; question: string }[] {
  const out: { id: string; question: string }[] = [];
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!f.name.endsWith('.yaml') || before.has(f.name)) continue;
    let d: unknown;
    try {
      d = parse(f.content);
    } catch {
      continue;
    }
    if (!d || typeof d !== 'object') continue;
    const x = d as Record<string, unknown>;
    if (x.propone !== slug) continue;
    const id = f.name.slice(0, -'.yaml'.length);
    out.push({ id, question: redact(typeof x.pregunta === 'string' && x.pregunta.trim() ? x.pregunta.trim() : id, secrets) });
  }
  return out;
}

/**
 * The decision files this run wrote, to check before it ends (POST /runs/:id/check-decisions): every new
 * one, a broken one too, since nobody else writes in the agent's clone; never one another agent proposed
 * (a full clone may bring others' in with a pull).
 */
export function ownNewDecisionFiles(
  files: { name: string; content: string }[],
  before: Set<string>,
  slug: string,
): { name: string; content: string }[] {
  return [...files]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((f) => {
      if (!f.name.endsWith('.yaml') || before.has(f.name)) return false;
      try {
        const propone = (parse(f.content) as Record<string, unknown> | null)?.propone;
        return typeof propone !== 'string' || propone === slug;
      } catch {
        return true;
      }
    });
}

/** What the agent is told, in its own session, when decisions it wrote would never reach anyone as they are. */
export function fixDecisionsPrompt(wrong: { name: string; problems: string[] }[], dir: string): string {
  return [
    'Antes de terminar: estas decisiones que has escrito no llegarán a nadie tal como están.',
    ...wrong.map((w) => `- ${dir}/${w.name}: ${w.problems.join('; ')}`),
    '',
    'Corrígelas con el formato de las decisiones de tus instrucciones, guárdalas como el resto de tu trabajo (commit, y push si lo subes tú) y termina con una línea de resumen.',
  ].join('\n');
}

/** Hides every secret this run holds from a line before it is printed or sent. */
export function redact(text: string, secrets: (string | null | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 8) out = out.split(s).join('[secreto]');
  return out;
}

/** What a crash is called in the failure report: its kind and a short message, never a secret. */
export function crashText(e: unknown, secrets: (string | null | undefined)[]): string {
  const what = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return redact(what, secrets).slice(0, 300);
}

/** The uid and gid of `user` in an /etc/passwd. */
export function passwdIds(passwd: string, user: string): { uid: number; gid: number; home: string } {
  for (const line of passwd.split('\n')) {
    const [name, , uid, gid, , home] = line.split(':');
    if (name === user && uid && gid && home) return { uid: Number(uid), gid: Number(gid), home };
  }
  throw new Error(`no user ${user}`);
}

/** The engine's Spanish for a run that ended badly, in the report's text. */
export function failureText(code: number | null, said: string | null): string {
  return said ?? (code === null ? 'Claude Code se cortó sin terminar.' : `Claude Code acabó con error (${code}).`);
}

/**
 * The decision files in `dir`, read by root after the agent is done: only
 * regular files, never through a symlink the agent left (it could point at
 * anything root can read), and none bigger than 64 KB.
 */
export function decisionFiles(dir: string): { name: string; content: string }[] {
  let names: string[];
  try {
    if (!lstatSync(dir).isDirectory()) return [];
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    if (!name.endsWith('.yaml')) return [];
    const path = join(dir, name);
    try {
      const st = lstatSync(path);
      if (!st.isFile() || st.size > 64 * 1024) return [];
      return [{ name, content: readFileSync(path, 'utf8') }];
    } catch {
      return [];
    }
  });
}

/** Where the runner clones the agent's other repos: `~/repos/<dir>`. */
export const reposDir = (home: string) => join(home, 'repos');

/**
 * git's arguments to clone one of the other repos: a read-only one shallow, as it is only read and can be big
 * (`ordago-apps`), and one the agent may write with its history but its files fetched as needed.
 */
export function cloneArgs(r: Pick<RepoAccess, 'cloneUrl' | 'write'>, dest: string): string[] {
  return ['clone', '--quiet', ...(r.write ? ['--filter=blob:none'] : ['--depth', '1', '--single-branch']), r.cloneUrl, dest];
}

/** What the guard is told about the other repos the agent may push to (guard.ts PUSH_RULES): the ones it writes and cloned. */
export function pushRules(repos: Pick<RepoAccess, 'repo' | 'dir' | 'write' | 'main'>[], home: string, cloned: Set<string>): { repo: string; dir: string; main: boolean }[] {
  return repos.filter((r) => r.write && cloned.has(r.repo)).map((r) => ({ repo: r.repo, dir: join(reposDir(home), r.dir), main: r.main === true }));
}

/** A repo as git's credential helper asks for it (`credential.useHttpPath`): its scheme, host and path, normalised. */
export function credentialKey(protocol: string, host: string, path: string): string {
  return `${protocol}://${host.toLowerCase()}/${path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '').toLowerCase()}`;
}

/** The same key for a clone URL. */
export const credentialKeyOf = (cloneUrl: string) => {
  const u = new URL(cloneUrl);
  return credentialKey(u.protocol.replace(':', ''), u.host, u.pathname);
};

/** Whether the record token is close enough to its end to ask the engine for a new one. */
export const tokenNearExpiry = (expiresAt: string, now: number) => Date.parse(expiresAt) - now < 5 * 60_000;

/**
 * Whether the engine closed the run itself when it refused the spec, and said
 * why in Ghostaff: then the runner sends no report. Any other refusal leaves
 * the run open, so the runner reports its failure.
 */
export function engineClosedRun(status: number, body: unknown): boolean {
  const code = (body as { error?: unknown } | null)?.error;
  return status === 409 && (code === 'no_subscription' || code === 'no_record');
}

/**
 * The most of a run's transcript kept, before gzip: Órdago's longest so far was under 1 MB. The engine
 * takes at most this gzipped, so a transcript within it always fits.
 */
export const MAX_TRANSCRIPT_BYTES = 20 * 1024 * 1024;

/** The line a transcript cut at its size ends with, before the run's final `result` event. */
export const CUT_EVENT = 'ghostaff_cut';

/** An image the transcript keeps only the size of: the agent saw it, and a screenshot is also a file of its run. */
function withoutImages(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutImages);
  if (!value || typeof value !== 'object') return value;
  const o = value as Record<string, unknown>;
  const source = o.source as { data?: unknown } | undefined;
  if (o.type === 'image' && typeof source?.data === 'string')
    return { ...o, source: { ...source, data: '', omitted_bytes: Buffer.byteLength(source.data) } };
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, withoutImages(v)]));
}

/**
 * A stream-json line without the images in it. A QA pass takes dozens of screenshots, and kept whole they
 * filled the transcript and cut its end (Órdago's, 2026-12-19).
 */
export function imagesLeftOut(line: string): string {
  if (!line.includes('"image"')) return line;
  try {
    return JSON.stringify(withoutImages(JSON.parse(line)));
  } catch {
    return line;
  }
}

/**
 * Where a run's stream-json goes, line by line, already redacted and without its images: up to `max` bytes. Past it, one
 * `ghostaff_cut` line and nothing more, but the final event (`end`), so a cut transcript still says how
 * the run ended.
 */
export function transcriptSink(write: (text: string) => void, max = MAX_TRANSCRIPT_BYTES) {
  let bytes = 0;
  let cut = false;
  let lastWritten = '';
  return {
    line(redacted: string) {
      if (cut || !redacted.trim()) return;
      const text = `${imagesLeftOut(redacted)}\n`;
      const size = Buffer.byteLength(text);
      if (bytes + size > max) {
        cut = true;
        write(`${JSON.stringify({ type: CUT_EVENT, bytes, max })}\n`);
        return;
      }
      write(text);
      bytes += size;
      lastWritten = redacted;
    },
    end(lastRedacted: string) {
      if (cut && lastRedacted.trim() && lastRedacted !== lastWritten) write(`${lastRedacted}\n`);
    },
  };
}

const TOOL_DETAIL = 160;

function toolLine(block: { name?: unknown; input?: unknown }): string {
  const input = (block.input ?? {}) as Record<string, unknown>;
  const raw = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? input.description ?? '';
  let detail = typeof raw === 'string' ? (raw.split('\n')[0] ?? '') : '';
  if (detail.length > TOOL_DETAIL) detail = `${detail.slice(0, TOOL_DETAIL)}…`;
  return detail ? `  → ${String(block.name)}: ${detail}` : `  → ${String(block.name)}`;
}

/**
 * A stream-json transcript as a person (or Dirección) reads it: what the agent said, which tool it used
 * and on what, and how it ended. Ported from ghostaff-ai/agents' herramientas/agente.py `resumir`.
 */
export function readableTranscript(lines: Iterable<string>): string {
  const out: string[] = [];
  for (const line of lines) {
    let e: { type?: string; message?: { content?: unknown }; is_error?: boolean; num_turns?: unknown; result?: unknown; max?: unknown };
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === 'assistant' && Array.isArray(e.message?.content)) {
      for (const b of e.message.content as { type?: string; text?: unknown; name?: unknown; input?: unknown }[]) {
        if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) out.push(b.text.trim());
        else if (b.type === 'tool_use') out.push(toolLine(b));
      }
    } else if (e.type === CUT_EVENT) {
      out.push(`\n[… transcripción cortada: pasaba de ${Number(e.max) / 1024 / 1024} MB …]`);
    } else if (e.type === 'result') {
      const how = e.is_error ? 'con error' : 'bien';
      const turns = typeof e.num_turns === 'number' ? `, en ${e.num_turns} turnos` : '';
      out.push(`\n=== Acabó ${how}${turns} ===\n${typeof e.result === 'string' ? e.result.trim() : ''}`.trimEnd());
    }
  }
  return out.join('\n');
}

/** The `git log` leftWork reads in a clone: what reached its remote since `since`; in the record, with the files each commit added. */
export function workLogArgs(since: string, record: boolean): string[] {
  return ['log', '--remotes', `--since=${since}`, '--format=%x01%an%x00%ae', ...(record ? ['--diff-filter=A', '--name-only'] : [])];
}

/**
 * Whether a run left work behind (`work`), and whether some of it is in a repo it writes (`code`), from `git log` with workLogArgs in each
 * clone, so only what reached the remote counts (a push moves the clone's remote-tracking branch): in a repo it
 * writes, a commit of its own on any branch; in the record (with `--diff-filter=A --name-only`), a commit of its
 * own that added a file, such as a finding or a plan. A commit that only changed files there (a line in its
 * register, a state file) is not work: an agent that logs every run would otherwise never look idle.
 * «Its own» is the run's author, name and email: every agent commits with the same email.
 */
export function leftWork(author: { name: string; email: string }, recordLog: string, repoLogs: string[]): { work: boolean; code: boolean } {
  const own = (log: string) =>
    log
      .split('\x01')
      .slice(1)
      .map((chunk) => chunk.split('\n'))
      .filter(([head]) => head === `${author.name}\x00${author.email}`);
  const code = repoLogs.some((log) => own(log).length > 0);
  return { work: code || own(recordLog).some(([, ...files]) => files.some((f) => f.trim() !== '')), code };
}

/**
 * Whether a request to one of the runner's servers on 127.0.0.1 was made to that address: a page in the agent's
 * browser can make its own name point at 127.0.0.1 (DNS rebinding) and then read the answers, but its requests
 * still carry its own name as Host.
 */
export function isLoopbackHost(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}
