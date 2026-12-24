// Ghostaff's agent runner: one run of one agent, from start to end, as one
// execution of the Cloud Run job `agent-runner` in ghostaff-prod
// (docs/plans/ongoing/ordago-agents-in-ghostaff.md, «Our runner»).
//
// The engine starts it with three variables only:
//   GHOSTAFF_RUN    the run (a row in agent_runs)
//   GHOSTAFF_NONCE  the run's one-time nonce; the engine keeps only its hash
//   ENGINE_URL      where to fetch the spec and report
//
// This process is root, and keeps every secret to itself. It proves who it is
// with a Google ID token from the metadata server and the nonce, fetches its
// spec once (prompt, model, tools, the record and a GitHub token for it, the
// agent's other repos with a token each, the organisation's Claude subscription
// and, when it has one, a token as its own Google Cloud account, kept in a file
// root renews), serves each repo's token to git on 127.0.0.1 through a credential
// helper, for that repo only (and to `gh`, gh.mjs, for a repo whose pull requests
// the agent handles), clones the record and the other repos (shallow
// when read-only) as the user `agente` and runs the unmodified Claude Code there as `agente`, with nothing
// in its environment but a placeholder for its credential (it reaches Anthropic through root's proxy on 127.0.0.1,
// which holds the subscription token: claudeProxy.ts), HOME, PATH and LANG, its Google Cloud and the organisation's
// secrets its agent row names, as stand-ins root changes for the key on the way to its maker (keyProxy.ts; one of a
// maker Ghostaff doesn't know goes as it is). Every one is hidden from what this process prints, keeps and reports.
// It keeps Claude Code's stream-json, redacted, in a file of its own, and serves the agent its earlier runs
// on 127.0.0.1 (pastRuns.ts), and its organisation's connected accounts' tools as an MCP server there
// (accountTools.ts). For an agent with a browser it launches Chromium as `agente` and, when the agent calls
// `necesito_persona`, hands its tab to the run's person (handoff.ts). At the end, or on any crash before it, it
// sends the transcript and reports to the engine (best effort).

import { spawn } from 'node:child_process';
import { chmodSync, chownSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { gzipSync } from 'node:zlib';
import { fileSaver, MCP_SERVER_NAME, serveAccountTools } from './accountTools';
import { BROWSER_SERVER_NAME, closeBrowser, mcpServersConfig } from './browser';
import { connectCdp } from './cdp';
import { launchChromium } from './chromium';
import { type ClaudeProxy, serveClaudeProxy, serveKeyProxy } from './claudeProxy';
import { type HeldKeys, holdKeys } from './keyProxy';
import { serveGoogleMetadata } from './googleMetadata';
import { EMULATOR_SERVER_NAME, serveEmulator } from './emulator';
import { output, run as runCommand } from './exec';
import { PUSH_RULES, recordDir } from './guard';
import { necesitoPersona } from './handoff';
import { createDesk } from './handoffDesk';
import { missedNote, saveAttachments } from './attachments';
import { outboxDir, outboxNote, readOutbox } from './outbox';
import { servePastRuns } from './pastRuns';
import { joinRelay } from './relay';
import { notRestoredNote, restoreState, savesFor, saveState, sessionIdOf } from './resume';
import { asUsage, type Used, usedBy, usedSince, usedTogether } from './usage';
import { ADDRESS_GREP, addressesIn, keyOf, type WebFile, type WebState, webTracker } from './web';
import { buildView, type Replay, replayAsRoot, replayNote, type RootGit } from './sparse';
import { startStreamer } from './streamer';
import { type RepoCredential, serveTokens } from './tokens';
import {
  accountRefused,
  agentEnv,
  claudeArgs,
  programOf,
  cloneArgs,
  crashText,
  credentialKeyOf,
  decisionFiles,
  engineClosedRun,
  failureText,
  gitEnv,
  leftWork,
  newDecisions,
  noteworthy,
  withNotes,
  passwdIds,
  pushRules,
  type GoogleAccess,
  readSpec,
  redact,
  reposDir,
  type Report,
  resultOf,
  type RunSpec,
  transcriptSink,
  MAX_TRANSCRIPT_BYTES,
  fixDecisionsPrompt,
  ownNewDecisionFiles,
  limitsOf,
  workLogArgs,
  tokenNearExpiry,
  endingOf,
} from './lib';

const METADATA_IDENTITY = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity';
const HELPER = '/opt/runner/apps/runner/src/credential-helper.mjs';
const AGENT_USER = 'agente';

const run = process.env.GHOSTAFF_RUN ?? '';
const nonce = process.env.GHOSTAFF_NONCE ?? '';
const engine = (process.env.ENGINE_URL ?? '').replace(/\/+$/, '');
delete process.env.GHOSTAFF_NONCE;

/** Every secret this run holds, so none is ever printed, reported or kept in the transcript. */
const secrets: string[] = [nonce];
let reported = false;
/** The run's transcript, root's alone until it is sent: set once Claude Code starts. */
let transcript: string | null = null;

async function idToken(): Promise<string> {
  const url = `${METADATA_IDENTITY}?${new URLSearchParams({ audience: engine, format: 'full' })}`;
  const res = await fetch(url, { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`metadata server ${res.status}`);
  return (await res.text()).trim();
}

async function callEngine(path: string, body: unknown, timeoutMs = 60_000): Promise<Response> {
  return fetch(`${engine}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await idToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/**
 * What is wrong with the decision files the run wrote, as the engine's sync will judge them (POST
 * /runs/:id/check-decisions, so both judge them the same); none when there are none or the engine does
 * not answer, as before the check existed.
 */
async function wrongDecisions(files: { name: string; content: string }[]): Promise<{ name: string; problems: string[] }[]> {
  if (!files.length) return [];
  const res = await callEngine(`/runs/${run}/check-decisions`, { nonce, files: files.slice(0, 100) }).catch(() => null);
  if (!res?.ok) return [];
  const body = (await res.json().catch(() => ({}))) as { problems?: unknown };
  return Array.isArray(body.problems)
    ? body.problems.filter(
        (p): p is { name: string; problems: string[] } =>
          !!p && typeof p.name === 'string' && Array.isArray(p.problems) && p.problems.every((x: unknown) => typeof x === 'string'),
      )
    : [];
}

/**
 * Sends the run's transcript to the engine (transcripts.ts), gzipped, before the report: once the run has
 * reported, the engine takes nothing more from it. Best effort: a run without one still reports.
 */
async function sendTranscript(): Promise<void> {
  if (!transcript || !existsSync(transcript) || statSync(transcript).size === 0) return;
  try {
    const res = await fetch(`${engine}/runs/${run}/transcript`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await idToken()}`, 'X-Ghostaff-Nonce': nonce, 'Content-Type': 'application/gzip' },
      body: gzipSync(readFileSync(transcript)),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) console.error(`the engine refused the transcript: ${res.status}`);
  } catch (e) {
    console.error('transcript not sent', crashText(e, secrets));
  }
}

/**
 * What the run had when it reached its subscription's limit, to the engine before the report (resume.ts), for
 * the execution that carries on. Best effort: without it, the next one starts over, told so.
 */
async function sendState(gz: Buffer): Promise<void> {
  try {
    const res = await fetch(`${engine}/runs/${run}/resume-state`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await idToken()}`, 'X-Ghostaff-Nonce': nonce, 'Content-Type': 'application/gzip' },
      body: new Uint8Array(gz),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) console.error(`the engine refused the saved state: ${res.status}`);
  } catch (e) {
    console.error('saved state not sent', crashText(e, secrets));
  }
}

/** The state an earlier execution of this run saved, or null when there is none to carry on from. */
async function fetchState(): Promise<Buffer | null> {
  try {
    const res = await callEngine(`/runs/${run}/resume-state/read`, { nonce }, 120_000);
    if (!res.ok) {
      console.error(`no saved state to carry on from: ${res.status}`);
      return null;
    }
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    console.error('saved state not read', crashText(e, secrets));
    return null;
  }
}

/** One of the conversation's files (attachments.ts), or null when it can't be had. */
async function fetchFile(path: string): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await callEngine(`/runs/${run}/files`, { nonce, path }, 120_000);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      console.error(`a file of the conversation was refused: ${res.status}`);
      if (res.status < 500) return null;
    } catch (e) {
      console.error('a file of the conversation was not read', crashText(e, secrets));
    }
  }
  return null;
}

async function report(r: Omit<Report, 'run' | 'nonce'>): Promise<void> {
  if (reported || !engine || !run) return;
  reported = true;
  await sendTranscript();
  const body: Report = { run, nonce, ...r, text: r.text === null ? null : redact(r.text, secrets) };
  // The engine answers once the reply is in its thread and the record is read: it gets time.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await callEngine('/runs/report', body, 300_000);
      if (res.ok) return;
      console.error(`the engine refused the report: ${res.status}`);
      if (res.status < 500) return;
    } catch (e) {
      console.error('report not sent', crashText(e, secrets));
    }
    if (attempt < 2) await new Promise((ok) => setTimeout(ok, 5_000 * (attempt + 1)));
  }
}

/**
 * One file the agent left in ~/outbox/ (an audio, an image or a PDF), to the engine with the run's nonce
 * (apps/engine/src/runOutbox.ts), which posts it in the agent's chat after the report. False when it didn't go: the
 * report then says so.
 */
async function sendOutboxFile(file: { name: string; mediaType: string; bytes: Buffer }): Promise<true | { why: string | null }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${engine}/runs/${run}/outbox?${new URLSearchParams({ name: file.name })}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await idToken()}`, 'Content-Type': file.mediaType, 'X-Run-Nonce': nonce },
        body: new Uint8Array(file.bytes),
        signal: AbortSignal.timeout(120_000),
      });
      if (res.ok) return true;
      console.error(`the engine refused ${file.name}: ${res.status}`);
      // An episode's fields the engine can't publish: its words say what to fix, for the people in the chat.
      if (res.status === 400) {
        const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
        if (body?.error === 'bad_episode' && typeof body.message === 'string') return { why: `el episodio no vale: ${body.message.slice(0, 300)}` };
      }
      if (res.status < 500) return { why: null };
    } catch (e) {
      console.error('outbox file not sent', file.name, crashText(e, secrets));
    }
  }
  return { why: null };
}

/** Uploads what the agent left in ~/outbox/; what didn't go out, as a line for the report. */
async function sendOutbox(home: string, uid: number): Promise<string | null> {
  const { files, skipped } = readOutbox(outboxDir(home), uid);
  const failed: string[] = [];
  for (const f of files) {
    const sent = await sendOutboxFile(f);
    if (sent === true) continue;
    if (sent.why) skipped.push({ name: f.name, why: sent.why });
    else failed.push(f.name);
  }
  return outboxNote(skipped, failed);
}

/**
 * The organisation's Google Cloud token, in a file `gcloud` and `bq` read on every call
 * (CLOUDSDK_AUTH_ACCESS_TOKEN_FILE). Root writes it and renews it through the engine before it
 * expires; the agent can read it, not replace it: the folder is root's, the file root's and its group's.
 */
function serveGoogleToken(first: GoogleAccess, gid: number): { file: string; current(): { token: string; expiresAt: string }; close(): void } {
  const dir = mkdtempSync('/tmp/ghostaff-gcloud-');
  chmodSync(dir, 0o711);
  const file = join(dir, 'token');
  const write = (token: string) => {
    const next = join(dir, 'token.next');
    writeFileSync(next, token, { mode: 0o640 });
    chownSync(next, 0, gid);
    chmodSync(next, 0o640);
    renameSync(next, file);
  };
  write(first.token);
  let { token, expiresAt } = first;
  let renewing = false;
  const timer = setInterval(async () => {
    if (renewing || !tokenNearExpiry(expiresAt, Date.now())) return;
    renewing = true;
    try {
      const r = await callEngine(`/runs/${run}/google-token`, { nonce });
      if (r.ok) {
        const fresh = (await r.json()) as { token: string; expiresAt: string };
        secrets.push(fresh.token);
        write(fresh.token);
        ({ token, expiresAt } = fresh);
      }
    } catch (e) {
      console.error('google token not renewed', crashText(e, secrets));
    } finally {
      renewing = false;
    }
  }, 30_000);
  return {
    file,
    current: () => ({ token, expiresAt }),
    close() {
      clearInterval(timer);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** git as the agent, never blocking: the record token server above answers git's helper from this process (exec.ts). */
function asAgent(ids: { uid: number; gid: number }, env: Record<string, string>, cwd?: string) {
  return (args: string[]) => runCommand('git', args, { uid: ids.uid, gid: ids.gid, env, cwd: cwd ?? env.HOME });
}

/**
 * Whether the run left work behind in the record or a repo it writes (leftWork). The record's log is read in the
 * agent's clone, or, for an agent that sees only its paths, in root's (`recordLog`): its own has no remote.
 */
async function workLeft(
  ids: { uid: number; gid: number },
  env: Record<string, string>,
  author: { name: string; email: string },
  since: string,
  record: string | (() => Promise<string>),
  others: { name: string; dir: string }[],
): Promise<{ work: boolean; code: boolean }> {
  const log = (dir: string, record: boolean) => output('git', workLogArgs(since, record), { uid: ids.uid, gid: ids.gid, env, cwd: dir });
  const recordLog = typeof record === 'function' ? await record() : existsSync(record) ? await log(record, true) : '';
  const repoLogs = await Promise.all(others.filter((r) => existsSync(r.dir)).map((r) => log(r.dir, false)));
  return leftWork(author, recordLog, repoLogs);
}

const yamlNames = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.yaml')) : []);

/**
 * Runs Claude Code, or our own harness when the run has an AI key, as the agent; its exit code (null when killed), its last stream-json line, and what it used.
 * Each line goes, redacted, to the logs and to the run's transcript (`transcriptFile`, root's alone);
 * with `append`, after what an earlier call of the same run wrote there, within the same cap.
 */
function runClaude(
  spec: RunSpec,
  /** Root's proxy to Anthropic, which holds the subscription token (claudeProxy.ts). */
  claude: ClaudeProxy,
  ids: { uid: number; gid: number; home: string },
  cwd: string,
  google: { tokenFile: string; metadataHost: string; project: string | null } | null,
  pastRuns: string,
  /** The token server, for `gh` (gh.mjs), when the agent handles some repo's pull requests. */
  tokens: string | null,
  /** The organisation's secrets as the agent gets them, and the way to the makers of the ones root holds (keyProxy.ts). */
  held: HeldKeys,
  transcriptFile: string,
  /** Claude Code's arguments (claudeArgs, and `--resume` to carry on a session) and what it reads first. */
  args: string[],
  input: string,
  append = false,
  onLine: (line: string) => void = () => {},
): Promise<{ code: number | null; last: string; used: Used | null; rateLimit?: unknown; sessionId: string | null }> {
  return new Promise((resolve, reject) => {
    const written = append && existsSync(transcriptFile) ? statSync(transcriptFile).size : 0;
    const fd = openSync(transcriptFile, append ? 'a' : 'w', 0o600);
    const sink = transcriptSink((text) => writeSync(fd, text), Math.max(0, MAX_TRANSCRIPT_BYTES - written));
    const [program, ...before] = programOf(spec);
    const child = spawn(program, [...before, ...args], {
      uid: ids.uid,
      gid: ids.gid,
      cwd,
      env: agentEnv(claude, ids.home, google, pastRuns, held, tokens, !!spec.ai, spec.slug, !!spec.browser),
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let last = '';
    let sessionId: string | null = null;
    let used: Used | null = null;
    const limits: { rateLimit?: unknown } = {};
    child.on('error', (e) => {
      closeSync(fd);
      reject(e);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (!line.trim()) return;
      last = line;
      onLine(line);
      sessionId = sessionId ?? sessionIdOf(line);
      used = usedTogether(used, usedBy(line));
      Object.assign(limits, limitsOf(line));
      const clean = redact(line, secrets);
      process.stdout.write(`${clean}\n`);
      sink.line(clean);
    });
    child.on('close', (code) => {
      sink.end(redact(last, secrets));
      closeSync(fd);
      resolve({ code, last, used, ...limits, sessionId });
    });
    child.stdin.end(input);
  });
}

async function main(): Promise<number> {
  if (!/^[0-9a-f-]{36}$/i.test(run) || nonce.length < 32 || !/^https?:\/\//.test(engine)) {
    throw new Error('set GHOSTAFF_RUN, GHOSTAFF_NONCE and ENGINE_URL');
  }
  // `holdsKeys`: this runner keeps the agent's keys from it (keyProxy.ts), without which the engine gives none.
  const res = await callEngine(`/runs/${run}/spec`, { nonce, holdsKeys: true });
  if (!res.ok) {
    // The engine closed the run itself (no subscription, no record) and said why in Ghostaff;
    // any other refusal leaves the run open, and the failure report below closes it.
    reported = engineClosedRun(res.status, await res.json().catch(() => null));
    throw new Error(`the engine refused the spec: ${res.status}`);
  }
  const spec = readSpec(await res.json());
  const others = spec.repos ?? [];
  // Every secret of the run, before anything starts that could print one: none is ever printed or reported.
  secrets.push(...(spec.ai ? [spec.ai.key] : [spec.claudeToken!]), spec.record.token, ...others.map((r) => r.token), ...(spec.secrets ?? []).map((s) => s.value));
  if (spec.google) secrets.push(spec.google.token);

  const ids = passwdIds(readFileSync('/etc/passwd', 'utf8'), AGENT_USER);
  // The subscription token stays here: Claude Code gets a placeholder and reaches Anthropic through root.
  // An AI key does too, for our own harness.
  const notReached = (e: unknown) => console.error('the AI was not reached', crashText(e, secrets));
  const ai = spec.ai ? await serveKeyProxy(spec.ai, notReached) : await serveClaudeProxy(spec.claudeToken!, notReached);
  // Its keys' values stay here too: the agent gets a stand-in for each one whose maker Ghostaff knows (keyProxy.ts).
  const held = await holdKeys({ secrets: spec.secrets ?? [], onSecret: (s) => secrets.push(s), onError: (e) => console.error('a key’s maker was not reached', crashText(e, secrets)) });
  // An agent that sees only its paths of the record holds no credential for it: root pushes for it (sparse.ts).
  const view = spec.record.paths && spec.record.writes ? { paths: spec.record.paths, writes: spec.record.writes } : null;
  const credentials = new Map<string, RepoCredential>([
    ...(view ? [] : [[credentialKeyOf(spec.record.cloneUrl), { ...spec.record, renew: () => callEngine(`/runs/${run}/record-token`, { nonce }) }] as [string, RepoCredential]]),
    ...others.map((r): [string, RepoCredential] => [
      credentialKeyOf(r.cloneUrl),
      {
        username: 'x-access-token',
        token: r.token,
        expiresAt: r.expiresAt,
        renew: () => callEngine(`/runs/${run}/repo-token`, { nonce, repo: r.repo }),
        ...(r.prs ? { gh: r.repo } : {}),
      },
    ]),
  ]);
  const tokens = await serveTokens(credentials, (token) => secrets.push(token), (e) => console.error('repo token not renewed', crashText(e, secrets)));
  /**
   * Root's git, in root's own repos only (sparse.ts): no system or global config, and the record's token in its
   * environment (root's /proc/<pid>/environ, which the agent cannot read; an argument it could).
   */
  const rootGit = (token: string): RootGit => (cwd, args, o = {}) =>
    output('git', args, {
      cwd,
      input: o.input,
      limit: 256 * 1024 * 1024,
      exact: true,
      env: {
        HOME: '/root',
        PATH: '/usr/local/bin:/usr/bin:/bin',
        LANG: 'C.UTF-8',
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.extraHeader',
        GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${spec.record.username}:${token}`).toString('base64')}`,
        ...o.env,
      },
    });
  // Root's own clone of the record and its scratch, 0700: the agent can neither read nor change them.
  const rootDir = view ? mkdtempSync('/tmp/ghostaff-record-') : null;
  const google = spec.google ? serveGoogleToken(spec.google, ids.gid) : null;
  const metadata = google && spec.google ? await serveGoogleMetadata(spec.google.account, spec.google.project, google.current) : null;
  // Earlier runs for the agent's `ghostaff` command, asked of the engine with this run's nonce.
  const past = await servePastRuns(
    (path, body) => callEngine(`/runs/${run}${path}`, { ...body, nonce }),
    (e) => console.error('earlier runs not read', crashText(e, secrets)),
  );
  // The browser (browser.ts): Chromium launched here as the agent, in a fresh profile deleted at the end (chromium.ts);
  // Claude Code starts Playwright's server, attached to it behind the desk's gate; what it saves goes to ~/navegador/.
  // `necesito_persona` hands its tab to the run's person (handoff.ts) over the runner's own DevTools connection.
  const browserDir = spec.browser ? join(ids.home, 'navegador') : null;
  if (browserDir) {
    mkdirSync(browserDir, { recursive: true });
    chownSync(browserDir, ids.uid, ids.gid);
  }
  const chromium = spec.browser ? await launchChromium(ids, (code) => console.error(`chromium exited on its own (${code})`)) : null;
  const desk = chromium ? createDesk() : null;
  const gate = desk ? await desk.serveGate() : null;
  const cdp = chromium ? await connectCdp(chromium.cdpUrl) : null;
  const handoff = desk && cdp
    ? necesitoPersona({
        ask: (path, body) => callEngine(`/runs/${run}${path}`, { ...body, nonce }),
        desk,
        cdp,
        join: joinRelay,
        stream: startStreamer,
        onSecret: (s) => secrets.push(s),
        onError: (e) => console.error('hand-off', crashText(e, secrets)),
      })
    : null;
  /** Ends a hand-off still open (at the engine, before the report), then the browser and its profile. Once. */
  let browserClosed: Promise<void> | null = null;
  const endBrowser = () =>
    (browserClosed ??= closeBrowser({ handoff, cdp, gate, chromium }, (what, e) => console.error(what, crashText(e, secrets))));
  // The connected accounts' tools, asked of the engine with this run's nonce (accountTools.ts), and the runner's own
  // (`necesito_persona`). Their config is in a folder of root's the agent can read, not change: a run with neither, or
  // whose list failed and that has no browser, has none.
  const filesDir = spec.accountTools || spec.emulator ? mkdtempSync('/tmp/ghostaff-adjuntos-') : null;
  if (filesDir) {
    chownSync(filesDir, 0, ids.gid);
    chmodSync(filesDir, 0o750);
  }
  const accountTools = (filesDir && spec.accountTools) || handoff
    ? await serveAccountTools({
        ask: (path, body) => callEngine(`/runs/${run}${path}`, { ...body, nonce }),
        onError: (e) => console.error('account tools', crashText(e, secrets)),
        saveFile: filesDir
          ? fileSaver(filesDir, ids.gid)
          : () => {
              throw new Error('this run has no folder for files');
            },
        fromEngine: !!spec.accountTools,
        local: handoff ? [handoff] : [],
      })
    : null;
  // The Android phone (emulator.ts). Creating its machine can take minutes, through every zone.
  const emulator = filesDir && spec.emulator
    ? await serveEmulator({
        ask: (path, body) => callEngine(`/runs/${run}${path}`, { ...body, nonce }, 10 * 60_000),
        ids,
        save: fileSaver(filesDir, ids.gid),
        onSecret: (s) => secrets.push(s),
        onError: (e) => console.error('emulator', crashText(e, secrets)),
      })
    : null;
  const browser = browserDir && chromium && gate ? { outputDir: browserDir, cdpUrl: chromium.cdpUrl, gateUrl: gate.url } : null;
  const mcpServers = [
    ...(accountTools ? [MCP_SERVER_NAME] : []),
    ...(browser ? [BROWSER_SERVER_NAME] : []),
    ...(emulator ? [EMULATOR_SERVER_NAME] : []),
  ];
  let mcpConfigPath: string | null = null;
  const mcpDir = mcpServers.length ? mkdtempSync('/tmp/ghostaff-mcp-') : null;
  if (mcpDir) {
    if (accountTools) secrets.push(accountTools.token);
    if (emulator) secrets.push(emulator.token);
    chmodSync(mcpDir, 0o711);
    mcpConfigPath = join(mcpDir, 'mcp.json');
    writeFileSync(mcpConfigPath, mcpServersConfig(accountTools, browser, emulator), { mode: 0o640 });
    chownSync(mcpConfigPath, 0, ids.gid);
    chmodSync(mcpConfigPath, 0o640);
  }
  // Root's folder (0700): the agent can neither read the transcript nor change what is sent.
  const transcriptDir = mkdtempSync('/tmp/ghostaff-transcript-');
  const webDir = mkdtempSync('/tmp/ghostaff-web-');
  chmodSync(webDir, 0o711);
  try {
    const env = gitEnv(ids.home);
    const git = asAgent(ids, env);
    await git(['config', '--global', 'user.name', spec.author.name]);
    await git(['config', '--global', 'user.email', spec.author.email]);
    // git says which repo it wants (useHttpPath), and the helper answers only for the run's own, each with its token.
    await git(['config', '--global', 'credential.helper', `!node ${HELPER} ${tokens.port}`]);
    await git(['config', '--global', 'credential.useHttpPath', 'true']);
    await git(['config', '--global', 'push.default', 'current']);
    const record = recordDir(ids.home);
    let viewOf: { full: string; base: string; branch: string } | null = null;
    if (view && rootDir) {
      // Root clones the whole record for itself and hands the agent a view of only its paths (sparse.ts).
      const full = join(rootDir, 'repo');
      const g = rootGit(spec.record.token);
      await g(rootDir, ['clone', '--quiet', '--no-checkout', spec.record.cloneUrl, full]);
      const built = await buildView(g, { full, work: rootDir, paths: view.paths });
      // Through a folder the agent may go into but not list, gone once it has cloned.
      const hand = mkdtempSync('/tmp/ghostaff-view-');
      try {
        chmodSync(hand, 0o711);
        const bundle = join(hand, 'registro.bundle');
        copyFileSync(built.bundle, bundle);
        chmodSync(bundle, 0o644);
        await git(['clone', '--quiet', bundle, record]);
      } finally {
        rmSync(hand, { recursive: true, force: true });
      }
      viewOf = { full, base: built.base, branch: built.branch };
    } else {
      await git(['clone', '--quiet', spec.record.cloneUrl, record]);
    }
    if (existsSync(join(record, '.githooks'))) await asAgent(ids, env, record)(['config', 'core.hooksPath', '.githooks']);
    // The other repos: one that does not clone leaves the run going without it.
    const cloned = new Set<string>();
    for (const r of others) {
      const dir = join(reposDir(ids.home), r.dir);
      try {
        await git(cloneArgs(r, dir));
        if (r.write && existsSync(join(dir, '.githooks'))) await asAgent(ids, env, dir)(['config', 'core.hooksPath', '.githooks']);
        cloned.add(r.repo);
      } catch (e) {
        console.error('repo not cloned', r.repo, crashText(e, secrets));
      }
    }
    // Which of them the agent may push to, for the guard: root's, readable, never the agent's to change.
    mkdirSync(dirname(PUSH_RULES), { recursive: true, mode: 0o755 });
    writeFileSync(PUSH_RULES, JSON.stringify(pushRules(others, ids.home, cloned)), { mode: 0o644 });

    // Where the agent leaves an audio, an image or a PDF for the people who work with it (outbox.ts): its own folder.
    const outbox = outboxDir(ids.home);
    mkdirSync(outbox, { recursive: true, mode: 0o755 });
    chownSync(outbox, ids.uid, ids.gid);
    const missedFiles = missedNote(await saveAttachments(spec.files ?? [], ids, fetchFile));

    const decisions = join(record, spec.decisionsDir);
    // Before a saved state is back: a decision it opened before the pause and had not pushed is still this run's.
    const before = new Set(yamlNames(decisions));
    // What the run can carry on from at its limit (resume.ts): the record and the repos it writes.
    const agent = { uid: ids.uid, gid: ids.gid, home: ids.home, env };
    // A view of the record is not saved at a pause: root pushes what it committed, and the next run gets a new view.
    const stateRepos = [
      ...(viewOf ? [] : [{ name: 'registro', dir: record }]),
      ...others.filter((r) => r.write && cloned.has(r.repo)).map((r) => ({ name: `repos/${r.dir}`, dir: join(reposDir(ids.home), r.dir) })),
    ];
    // The addresses in the clones as this run found them (web.ts), listed before the agent, or what it had left, is in them.
    const webSpec = spec.ai && spec.web ? spec.web : null;
    const written = new Set<string>();
    for (const dir of webSpec?.first ? [record, ...others.filter((r) => cloned.has(r.repo)).map((r) => join(reposDir(ids.home), r.dir))] : []) {
      // git's 1 is «none», not a failure; one that fails gives no address, and the run goes on.
      const text = await output('git', ADDRESS_GREP, { uid: ids.uid, gid: ids.gid, env, cwd: dir, limit: 64 * 1024 * 1024 }).catch(() => '');
      for (const a of addressesIn(text)) written.add(keyOf(a));
    }
    // Started again after a pause at the limit: the state it saved back in place, before anything reads the record.
    let resumeSession: string | null = null;
    let resumeNote = '';
    let usedBefore: Used | null = null;
    let webBefore: WebState | null = null;
    if (spec.resume) {
      const gz = await fetchState();
      if (gz) {
        try {
          const back = await restoreState({ agent, repos: stateRepos, gz });
          resumeSession = back.sessionId;
          usedBefore = back.used;
          webBefore = back.web ?? null;
          resumeNote = notRestoredNote(back.notRestored);
        } catch (e) {
          console.error('saved state not put back', crashText(e, secrets));
        }
      }
    }

    // A run that had started before and lost its state no longer knows what its clones held then: nothing in them counts.
    const web = webSpec ? webTracker(webBefore ?? { searched: 0, opened: 0, given: [...written] }, webSpec) : null;
    /** The harness's limits and what it has done so far, in a file of root's the agent can read, not change. */
    const webArgs = () => {
      if (!web || !webSpec) return [];
      const { searches, pages, links } = webSpec;
      const file = join(webDir, 'web.json');
      writeFileSync(file, JSON.stringify({ searches, pages, links, ...web.state } satisfies WebFile));
      chownSync(file, 0, ids.gid);
      chmodSync(file, 0o640);
      return ['--web', file];
    };

    // What it pushed from here on is this run's work (leftWork); git's dates are to the second.
    const startedAt = new Date(Math.floor(Date.now() / 1000) * 1000 - 1000).toISOString();
    transcript = join(transcriptDir, 'run.jsonl');
    const claude = (args: string[], input: string, append = false) =>
      runClaude(
        spec,
        ai,
        ids,
        record,
        google && metadata && spec.google ? { tokenFile: google.file, metadataHost: metadata.host, project: spec.google.project } : null,
        past.url,
        others.some((r) => r.prs && cloned.has(r.repo)) ? `http://127.0.0.1:${tokens.port}` : null,
        held,
        transcript!,
        [...args, ...webArgs()],
        input,
        append,
        web?.line,
      );
    let ran =
      resumeSession && spec.resume
        ? await claude([...claudeArgs(spec, mcpConfigPath, mcpServers), '--resume', resumeSession], spec.resume.prompt + resumeNote + missedFiles)
        : await claude(claudeArgs(spec, mcpConfigPath, mcpServers), spec.prompt + resumeNote + missedFiles);
    // Claude Code could not carry on the session (it never started it): start over, as the prompt says.
    if (resumeSession && !ran.sessionId) {
      console.error('the session did not resume; starting over');
      usedBefore = null;
      ran = await claude(claudeArgs(spec, mcpConfigPath, mcpServers), spec.prompt + resumeNote + missedFiles);
    }
    const { code, last, rateLimit } = ran;
    let used = ran.used;
    const result = resultOf(last);
    const ok = code === 0 && result.ok;
    // Its new decisions as the record's sync will read them: one that does not read reaches no one, so the
    // agent fixes them now, in its own session, once. What it says then is not the run's summary.
    if (ok && ran.sessionId) {
      const wrong = await wrongDecisions(ownNewDecisionFiles(decisionFiles(decisions), before, spec.slug));
      if (wrong.length) {
        console.error(`${wrong.length} decisions would reach no one: the agent fixes them`);
        const fix = await claude(
          [...claudeArgs(spec, mcpConfigPath, mcpServers), '--resume', ran.sessionId],
          fixDecisionsPrompt(wrong, spec.decisionsDir),
          true,
        ).catch((e) => {
          console.error('decisions not fixed', crashText(e, secrets));
          return null;
        });
        used = usedTogether(used, fix?.used ?? null);
        if (fix && fix.code !== 0) console.error(`decisions not fixed: Claude Code ended with ${fix.code}`);
      }
    }
    // Claude Code is done with the browser: a hand-off still open is closed now, while the engine still takes the
    // run's calls, and Chromium goes before anything reads what the agent left.
    await endBrowser();
    // Only the ones someone will see count as opened.
    const unseen = new Set((await wrongDecisions(ownNewDecisionFiles(decisionFiles(decisions), before, spec.slug))).map((w) => w.name));
    const opened = newDecisions(
      decisionFiles(decisions).filter((f) => !unseen.has(f.name)),
      before,
      spec.slug,
      secrets,
    );
    const said = ok ? result.text : failureText(code, result.text);
    const missed = await sendOutbox(ids.home, ids.uid).catch((e) => `No he podido leer ~/outbox/ (${crashText(e, secrets)}).`);
    // Stopped by its account, at a limit or a key out of credit: what it had goes to the engine, which pauses the run
    // or moves it to another account (resume.ts).
    const saves = ok ? null : savesFor({ rateLimit, last, onKey: !!spec.ai });
    if (saves) {
      const stage = mkdtempSync('/tmp/ghostaff-state-');
      try {
        // What it used goes with the conversation, whose running total the next execution carries on; without one it starts at zero.
        const carried = saves === 'conversation' ? { sessionId: ran.sessionId, used } : { sessionId: null, used: null };
        const gz = await saveState({ agent, repos: stateRepos, ...carried, web: web?.state ?? webBefore, secrets, stage });
        if (gz) await sendState(gz);
      } catch (e) {
        console.error('state not saved', crashText(e, secrets));
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    }
    // A view of the record: what the agent committed, root checks and pushes (sparse.ts), at a pause too.
    let token = spec.record.token;
    let replayed: Replay | null = null;
    if (viewOf && rootDir) {
      const fresh = await callEngine(`/runs/${run}/record-token`, { nonce }).catch(() => null);
      if (fresh?.ok) {
        token = ((await fresh.json().catch(() => ({}))) as { token?: string }).token ?? token;
        secrets.push(token);
      }
      const head = await output('git', ['rev-parse', '--verify', 'HEAD^{commit}'], { uid: ids.uid, gid: ids.gid, env, cwd: record }).catch(() => '');
      // Nothing of the agent's runs while root reads its clone: no file swapped for a link halfway.
      await stopAgent(ids);
      replayed = await replayAsRoot(rootGit(token), {
        ...viewOf,
        work: mkdtempSync(join(rootDir, 'replay-')),
        agentObjects: join(record, '.git', 'objects'),
        head,
        paths: view!.paths,
        writes: view!.writes,
        committer: spec.author,
      }).catch((e): Replay => {
        console.error('record not pushed', crashText(e, secrets));
        return { outcome: 'failed' };
      });
    }
    const pushNote = replayNote(replayed);
    const fullDir = viewOf?.full;
    const left = await workLeft(
      ids,
      env,
      spec.author,
      startedAt,
      fullDir ? () => rootGit(token)(fullDir, workLogArgs(startedAt, true)) : record,
      stateRepos.filter((r) => r.dir !== record),
    ).catch((e) => {
      console.error('pushed work not read', crashText(e, secrets));
      return { work: false, code: false };
    });
    const usedNow = usedSince(usedBefore, used);
    const webUsed = web?.used();
    const notes = [missed, pushNote].filter((n): n is string => !!n);
    await report({
      ok: ok && !pushNote,
      pushedWork: left.work,
      pushedCode: left.code,
      // Said only when an audio didn't go out or the record wasn't pushed; a «SIN NOVEDAD» with it stops being one.
      text: withNotes(said, notes),
      noteworthy: !ok || noteworthy(result.text) || opened.length > 0 || notes.length > 0,
      decisions: opened,
      ...(usedNow ? { usage: asUsage(usedNow) } : {}),
      ...(webUsed ? { web: { model: webUsed.model, searches: webUsed.searches, usage: asUsage(webUsed.tokens) } } : {}),
      rateLimit,
      refused: !ok && accountRefused(last),
      model: spec.model,
      ...endingOf(last),
    });
    return ok && !pushNote ? 0 : 1;
  } finally {
    await endBrowser();
    ai.close();
    held.close();
    tokens.close();
    google?.close();
    metadata?.close();
    past.close();
    accountTools?.close();
    emulator?.close();
    if (mcpDir) rmSync(mcpDir, { recursive: true, force: true });
    rmSync(webDir, { recursive: true, force: true });
    if (filesDir) rmSync(filesDir, { recursive: true, force: true });
    if (rootDir) rmSync(rootDir, { recursive: true, force: true });
  }
}

/** Ends every process of the agent's user: one left in the background could change its clone while root reads it. */
async function stopAgent(ids: { uid: number; gid: number }): Promise<void> {
  // kill(-1) from the agent's own user reaches only its processes; on Linux not the caller, which then exits.
  await runCommand(process.execPath, ['-e', "process.kill(-1, 'SIGKILL')"], { uid: ids.uid, gid: ids.gid }).catch(() => {});
}

main()
  .then((code) => process.exit(code))
  .catch(async (e: unknown) => {
    const what = crashText(e, secrets);
    console.error('run failed', what);
    await report({ ok: false, text: `Se cortó antes de acabar (${what}).`, noteworthy: true, decisions: [] }).catch(() => {});
    process.exit(1);
  });
