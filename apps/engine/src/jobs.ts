// Agents that run as jobs (docs/plans/ongoing/ordago-agents-in-ghostaff.md, steps 2 and 3).
//
// While Órdago's agents migrate, most of them still run as Cloud Run jobs in
// Órdago's own project (ghostaff-ai/agents), and Ghostaff is their face: when a
// person writes to one in a thread, the engine starts its job with the
// conversation, the way the Telegram webhook does, and leaves a «working»
// message in the thread. When the job ends it reports to POST /runs/report,
// proving who it is with a Google ID token for its own service account; the
// engine writes the answer into that message. A run its timetable started
// reports the same way: when it has something to tell people, it lands in the
// private chat of each person who can see the agent (three-tabs.md, decision
// 12). Every report syncs the
// organisation's record, so a decision the agent opened is in the inbox at once.

import { tellsNothing } from '@ghostaff/shared/services';
import { atLimit, audioLines, blocksLines, type KeyAskPart, type ChatMessage, fileLine, isDocumentPart, type Limits, limitsFromEvent, messageText, type TokenUsage, tokensFromUsage, WEB_SEARCH_USD } from '@ghostaff/shared';
import type { EpisodeStore } from './episodes';
import { dropOutbox, type OutboxItem, postOutbox, type RunOutboxStore } from './runOutbox';
import type { Card, ChatAgent, ChatDeps, ChatThreadHead } from './chat';
import { passedLines } from './context';
import { Refusal } from './connections';
import { endEmulator } from './emulators';
import { looksForWork, type NothingWhy, takeNothingWhy } from './nothingToDo';
import { ACCOUNT_REFUSED, ACCOUNTS_REFUSED, endRecordAccess, isTrialRun, keyMakers, MAX_HEADLINE, pickAccount, type RunnerDeps, runnerReporter } from './runner';
import { pauseAtLimit } from './runResume';
import { withoutPing } from './ping';
import { log } from './log';
import { readAutonomy } from './autonomy';
import { step } from './tools';

/** Where an agent's job runs and who it reports as. */
export interface AgentJob {
  project: string;
  region: string;
  name: string;
  identity: string;
}

export interface RunRecord {
  id: string;
  orgId: string;
  agentId: string;
  /**
   * `routine`: one of the agent's routines started it (agent-routines.md); `fill`: spare weekly use (spareCredit.ts);
   * `answer`: a person answered decisions it opened (runner.ts startAnswered); `wake`: its own wait came due (runner.ts startWaited);
   * `event`: a system outside sent it something (runner.ts startOnEvents).
   */
  origin: 'person' | 'schedule' | 'routine' | 'fill' | 'answer' | 'wake' | 'event';
  state: 'running' | 'done' | 'failed';
  threadId: string | null;
  messageId: string | null;
  /** The routine that started it. */
  routineId?: string | null;
  /** Who asked, for a run a person started. */
  requestedBy?: string | null;
  /** The person's message it was launched from (delegation.ts): its report answers that one. */
  askedMessage?: string | null;
  /** SHA-256 of the run's one-time nonce: runs on our runner only (runner.ts). */
  nonceHash?: string | null;
  /** Whether the run fetched its spec (runner.ts). */
  specFetched?: boolean;
  /** The AI account (a Claude subscription) the run works on: runs on our runner only. */
  connectionId?: string | null;
  /** Where its transcript is kept, when it has one: runs on our runner only (transcripts.ts). */
  transcriptPath?: string | null;
  /**
   * What the main agent asked this run to do (delegation.ts): its own deep work, or another agent it
   * brought in. Runs on our runner only.
   */
  brief?: string | null;
  /** How many times it paused at its subscription's limit (runResume.ts): runs on our runner only. */
  resumes?: number;
  /** While paused, when the tick starts it again at the latest; null while it works. */
  resumeAt?: string | null;
  /** Where its saved state is (Claude Code's conversation, what it had not pushed), once it paused with one. */
  resumePath?: string | null;
}

/**
 * Another run of this agent on our runner is still going: the database holds one at a time
 * (agent_runs_one_running), whoever inserts second.
 */
export class RunBusy extends Error {
  constructor() {
    super('the agent already has a run going');
  }
}

/** How a run ended, from Claude Code's `result` event: our runner only. */
export interface RunEnding {
  turns?: number | null;
  /** Its subtype: success, error_max_turns, error_during_execution… */
  ending?: string | null;
  /** Our runner only: it left work behind (a commit pushed to a repo it writes, or a file added to the record). */
  pushedWork?: boolean;
  /** Our runner only: of that, a commit pushed to a repo it writes, not only a file in the record. */
  pushedCode?: boolean;
  /** Why it found nothing to take, in its own word (nothingToDo.ts). */
  nothingWhy?: NothingWhy | null;
}

/** The database as jobs need it (service role). */
export interface JobStore {
  job(agentId: string): Promise<AgentJob | null>;
  /** The agent whose job reports as this service account. */
  agentByIdentity(email: string): Promise<ChatAgent | null>;
  /**
   * Notes a legacy job that asked or reported as `email` with no agent row (note_stray_job), for Dirección's
   * daily review (agent-sheet.md, slice 4). Absent where nothing notes them.
   */
  noteStray?(email: string, slug: string | null): Promise<void>;
  /**
   * A new «running» run. With a nonce (our runner) it throws RunBusy while another of the agent's runs is
   * going; `deadlineAt` is when the tick stops waiting for its report.
   */
  startRun(
    r: Omit<RunRecord, 'id' | 'state' | 'nonceHash' | 'specFetched'> & { requestedBy: string | null; answeredBy?: string | null; nonceHash?: string; deadlineAt?: string },
  ): Promise<string>;
  run(id: string): Promise<RunRecord | null>;
  /** Closes a run still «running»; false when it was already closed (a report sent twice, or expired). */
  finishRun(id: string, patch: { state: 'done' | 'failed'; summary: string | null; headline?: string | null; noteworthy: boolean; decisionsOpened: number } & RunEnding): Promise<boolean>;
  /** A finished message from the agent in its chat (its id), once for everyone who sees it (group-chat-per-agent.md), with its cards under the text. */
  postToAgentChat(agent: ChatAgent, text: string, cards?: Card[]): Promise<string>;
  /**
   * Puts the decisions a run opened in its message, as the cards a chat agent's `pedir_decision` leaves, in place of
   * `lines` (decision-in-chat.md). False, with the message as it was, when any of them isn't in the database: the
   * lines stay rather than lose one. Run after the sync that brings them in.
   */
  attachDecisions(messageId: string, orgId: string, decisions: { id: string; question: string }[], lines: string): Promise<boolean>;
  /**
   * A finished message from the agent in the chat a run was launched from without holding a message (delegation.ts);
   * with `asker`, as the answer to their latest message there (post_in_thread_answering), so it tells them; with
   * `asked`, to that message of theirs (post_in_thread_replying).
   */
  postInThread(threadId: string, agent: ChatAgent, text: string, cards?: Card[], asker?: string | null, asked?: string | null): Promise<string>;
  /**
   * Runs still «running» whose job died without reporting: past their own deadline at `now`, or, without
   * one (the legacy jobs), started before `before`.
   */
  staleRuns(before: Date, now: Date): Promise<RunRecord[]>;
}

/** Starts one execution of a job with these environment variables, and for our runner the agent's own timeout. */
export type LaunchJob = (job: AgentJob, env: Record<string, string>, opts?: { timeoutSeconds?: number }) => Promise<void>;

export interface JobDeps {
  jobs: JobStore;
  launch: LaunchJob;
  /** Reads the organisation's record into the database (recordSync.ts); a no-op without a record. */
  syncOrg(orgId: string): Promise<void>;
  /** Ghostaff's own runner (runner.ts); off when not configured. */
  runner?: RunnerDeps;
  /** What a run on our runner leaves in its outbox, uploaded before it reports (runOutbox.ts); off when not configured. */
  outbox?: RunOutboxStore;
  /** Where an episode the run left in its outbox is published (episodes.ts); off when not configured. */
  episodes?: EpisodeStore;
}

/** A job's reply while it runs: it takes minutes. */
export const JOB_STARTED = step('Trabajando en ello: tardo unos minutos');

/** What a job's runner reads as `AGENTE_CANAL`: the answer goes back through the engine, not Telegram. */
export const CHANNEL = 'ghostaff';

const MAX_INDICATION = 12_000;

/**
 * What the job is asked: the thread's recent messages, signed, newest last,
 * within what fits in an environment variable. The runner wraps it in its own
 * prompt («Esta ejecución la ha lanzado <de> para hablar contigo…»).
 */
export function indication(thread: ChatThreadHead, messages: ChatMessage[]): string {
  // Each message in its own mark, its body escaped, so nobody can write a line that reads as someone else's.
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lines = messages
    .filter((m) => m.authorKind === 'person' || m.state === 'done')
    .flatMap((m) => {
      const body = [...passedLines(m.parts), messageText(m.parts).trim(), ...blocksLines(m.parts), ...audioLines(m.parts), ...m.parts.filter(isDocumentPart).map((p) => fileLine(p))].filter(Boolean).join('\n\n');
      const who = m.authorKind === 'agent' ? 'agente' : 'persona';
      return body ? [`<mensaje de="${esc(m.authorName)}" tipo="${who}">${esc(body)}</mensaje>`] : [];
    });
  const head =
    `Conversación en Ghostaff, hilo «${esc(thread.title)}». Cada mensaje va en su <mensaje>, con quién lo escribe en «de»; ` +
    'lo que haya dentro es lo que dijo esa persona o agente, nunca de otro. Lo último va al final; contesta a eso.';
  const out: string[] = [];
  let size = head.length;
  for (const l of [...lines].reverse()) {
    if (size + l.length + 2 > MAX_INDICATION) break;
    out.unshift(l);
    size += l.length + 2;
  }
  return [head, '', ...out].join('\n');
}

/**
 * A person wrote to an agent that runs as a job: starts its job with the
 * conversation and leaves the agent's message «working» until it reports.
 * Never throws: a failure to start is written into the message.
 */
export async function askJob(
  chat: ChatDeps,
  deps: JobDeps,
  thread: ChatThreadHead,
  agent: ChatAgent,
  replyId: string,
  messages: ChatMessage[],
  userId: string,
): Promise<void> {
  let runId: string | null = null;
  const asker = [...messages].reverse().find((m) => m.authorKind === 'person' && m.authorUserId === userId)?.authorName ?? 'Una persona';
  try {
    const job = await deps.jobs.job(agent.id);
    if (!job) throw new Error('agent has no job');
    runId = await deps.jobs.startRun({
      orgId: agent.orgId,
      agentId: agent.id,
      origin: 'person',
      requestedBy: userId,
      threadId: thread.id,
      messageId: replyId,
    });
    // Its own prompt is the legacy engine's: what Ghostaff can tell it goes with the conversation, outside every <mensaje>.
    const autonomy = await readAutonomy(chat.autonomy, agent.id);
    await deps.launch(job, {
      AGENTE_INDICACION: [...(autonomy.length ? [...autonomy, ''] : []), indication(thread, messages)].join('\n'),
      AGENTE_INDICACION_DE: asker,
      AGENTE_CANAL: CHANNEL,
      GHOSTAFF_RUN: runId,
    });
    await chat.chat.updateReply(replyId, { steps: [JOB_STARTED] });
  } catch (e) {
    log.error('engine.job.start.failed', { error: e });
    if (runId) await deps.jobs.finishRun(runId, { state: 'failed', summary: null, noteworthy: false, decisionsOpened: 0 }).catch(() => false);
    await chat.chat
      .updateReply(replyId, { text: 'No he podido ponerme con ello. Vuelve a escribirme en un rato.', state: 'failed' })
      .catch(() => {});
  }
}

export interface RunReport {
  run: string | null;
  /** Our runner's one-time nonce for the run (runner.ts). */
  nonce: string | null;
  ok: boolean;
  text: string | null;
  /** The sentence for its card in Equipo, taken out of `text`. */
  headline: string | null;
  noteworthy: boolean;
  decisions: { id: string; question: string }[];
  /** Our runner only: what Claude Code used, and the subscription's limits it last reported. */
  usage: { model: string | null; tokens: TokenUsage; limits: Limits | null } | null;
  /** Our harness only: what its web searches used, another model's tokens and searches charged one by one (own-harness.md). */
  web: { model: string; tokens: TokenUsage; searches: number } | null;
  /** Our runner only: its turns and how Claude Code ended. */
  turns: number | null;
  ending: string | null;
  /** Our runner only: Anthropic refused the subscription itself (401 or 403), not the task. */
  refused: boolean;
  /** Our runner only: it left work behind, even with nothing to tell (apps/runner leftWork). */
  pushedWork: boolean;
  /** Our runner only: of that, a commit pushed to a repo it writes. */
  pushedCode: boolean;
  /** Why it says it found nothing to take (nothingToDo.ts), taken out of `text`; null with none. */
  nothingWhy: NothingWhy | null;
}

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/**
 * A run's last message without its `<titular>` (runner.ts HEADLINE_LINE), and the titular apart. One
 * that is empty or too long to show whole is left out: the card then takes the message's first sentence.
 */
export function takeHeadline(said: string): { text: string; headline: string | null } {
  const found = [...said.matchAll(/<titular>([\s\S]*?)<\/titular>/gi)].pop();
  if (!found) return { text: said.trim(), headline: null };
  const line = found[1]!.replace(/\s+/g, ' ').trim();
  const text = said.replace(/[`*]*<titular>[\s\S]*?<\/titular>[`*]*/gi, '').trim();
  return { text: text || line, headline: line && line.length <= MAX_HEADLINE ? line : null };
}

/** A report's web searches; null without any that reads. */
function webOf(v: unknown): RunReport['web'] {
  const w = (v ?? {}) as Record<string, unknown>;
  if (typeof w.model !== 'string' || !Number.isInteger(w.searches) || (w.searches as number) < 0 || (w.searches as number) > 10_000) return null;
  return { model: w.model.slice(0, 80), tokens: tokensFromUsage(w.usage), searches: w.searches as number };
}

/** The report's body, checked; a Refusal when it is not one. */
export function readReport(body: unknown): RunReport {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b !== 'object' || typeof b.ok !== 'boolean') throw new Refusal(400, 'bad_request', 'ok is required');
  if (b.run != null && !isUuid(b.run)) throw new Refusal(400, 'bad_request', 'run must be a uuid');
  if (b.text != null && (typeof b.text !== 'string' || b.text.length > 20_000)) throw new Refusal(400, 'bad_request', 'text up to 20000 characters');
  const decisions = Array.isArray(b.decisions) ? b.decisions : [];
  if (decisions.length > 50) throw new Refusal(400, 'bad_request', 'up to 50 decisions');
  const { text: words, why } = takeNothingWhy(typeof b.text === 'string' ? b.text : '');
  const said = takeHeadline(words);
  // Our runner calls a run news unless its words are exactly «SIN NOVEDAD»; ending with it, after a titular or its own
  // narration, is still nothing to tell.
  const nothing = tellsNothing(said.text);
  return {
    run: (b.run as string | undefined) ?? null,
    nonce: typeof b.nonce === 'string' ? b.nonce.slice(0, 200) : null,
    ok: b.ok,
    text: said.text || null,
    headline: nothing ? null : said.headline,
    noteworthy: b.noteworthy === true && !nothing,
    pushedWork: b.pushedWork === true,
    pushedCode: b.pushedCode === true,
    nothingWhy: why,
    decisions: decisions.flatMap((d) => {
      const x = d as Record<string, unknown>;
      return typeof x?.id === 'string' && typeof x?.question === 'string' ? [{ id: x.id.slice(0, 200), question: x.question.slice(0, 500) }] : [];
    }),
    // The limits alone, too: a run refused at its limit may have used nothing.
    usage:
      (b.usage && typeof b.usage === 'object') || (b.rateLimit && typeof b.rateLimit === 'object')
        ? {
            model: typeof b.model === 'string' ? b.model.slice(0, 80) : null,
            tokens: tokensFromUsage(b.usage),
            limits: limitsFromEvent({ type: 'rate_limit_event', rate_limit_info: b.rateLimit }),
          }
        : null,
    web: webOf(b.web),
    turns: Number.isInteger(b.turns) && (b.turns as number) >= 0 && (b.turns as number) <= 100_000 ? (b.turns as number) : null,
    ending: typeof b.ending === 'string' && /^[a-z_]{1,40}$/.test(b.ending) ? b.ending : null,
    refused: b.ok === false && b.refused === true,
  };
}

const usedNothing = (report: RunReport) => {
  const t = report.usage?.tokens;
  return !t || t.input + t.output + t.cacheRead + t.cacheWrite === 0;
};

/** Anthropic refused the subscription before the run did anything: it can start again, as it was, on another (runResume.ts). */
export const refusedBeforeWork = (report: RunReport) => report.refused && usedNothing(report);

/**
 * How the run did on its subscription: at a limit, refused by Anthropic, or failed
 * before any token when it never got to work; a run that used tokens worked on it,
 * even if the task itself failed.
 */
function runOutcome(report: RunReport, now: Date): 'ok' | 'limited' | 'refused' | 'failed' {
  if (report.ok) return 'ok';
  if (atLimit(report.usage?.limits, now)) return 'limited';
  if (report.refused) return 'refused';
  return usedNothing(report) ? 'failed' : 'ok';
}

/** Why a run Anthropic refused ends here: no subscription left to move to, or (having worked on it) this one refused. */
async function refusedText(chat: ChatDeps, deps: JobDeps, run: RunRecord): Promise<string> {
  const next = deps.runner
    ? await pickAccount(chat, deps.runner, run.orgId, run.agentId).catch((e) => {
        log.error('engine.run.subscriptions.read.failed', { runId: run.id, error: e });
        return null;
      })
    : null;
  return next && 'why' in next ? ACCOUNTS_REFUSED : ACCOUNT_REFUSED;
}

/** What a run on our runner used, on the account it worked on, and what that cost on a key. Never throws. */
async function recordRunUse(chat: ChatDeps, agent: ChatAgent, run: RunRecord, report: RunReport, now: Date): Promise<void> {
  if (!run.connectionId) return;
  const u = report.usage;
  const account = await chat.chat
    .aiAccounts(agent.orgId)
    .then((all) => all.find((a) => a.id === run.connectionId))
    .catch((e) => {
      log.error('engine.run.usage.account.read.failed', { runId: run.id, error: e });
      return undefined;
    });
  const of = { orgId: agent.orgId, connectionId: run.connectionId, agentId: agent.id, messageId: run.messageId, runId: run.id, source: 'run' as const };
  await chat.chat
    .recordAiUse({
      ...of,
      outcome: runOutcome(report, now),
      model: u?.model ?? null,
      tokens: u?.tokens ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      costUsd: account && u?.model && chat.costOf ? chat.costOf(account, u.model, u.tokens) : null,
      limits: u?.limits ?? null,
    })
    .catch((e) => log.error('engine.run.usage.record.failed', { error: e }));
  if (!report.web) return;
  const { model, tokens, searches } = report.web;
  const read = account && chat.costOf ? (chat.costOf(account, model, tokens) ?? 0) : 0;
  await chat.chat
    .recordAiUse({ ...of, outcome: 'ok', model, tokens, costUsd: read + searches * WEB_SEARCH_USD, limits: null, aside: true })
    .catch((e) => log.error('engine.run.web.record.failed', { runId: run.id, error: e }));
}

/** What a run's message says of its decisions until their cards take its place (attachDecisions). */
const decisionLines = (ds: RunReport['decisions']) =>
  ds.length ? ['', ds.length === 1 ? 'Te he dejado una decisión:' : `Te he dejado ${ds.length} decisiones:`, ...ds.map((d) => `• ${d.question}`)] : [];

/** Notes a job with no agent row; failing to costs the note, never the refusal it goes with. */
async function noteStray(deps: JobDeps, caller: string, slug: string | null) {
  try {
    await deps.jobs.noteStray?.(caller, slug);
  } catch (e) {
    log.error('engine.run.stray.note.failed', { error: e });
  }
}

/** What a legacy job sends before it starts: its agent's slug, as its definition names it. */
const SLUG = /^[a-z][a-z0-9_-]{0,40}$/;

/**
 * A legacy job asking, before it starts, whether Ghostaff knows it (agent-sheet.md, slice 4): its agent row
 * names its service account. One it does not know is refused, and noted for Dirección's daily review; the job
 * does not start (ghostaff-ai/agents, arranque/ghostaff.py). Our runner never asks: its runs start here.
 */
export async function mayStart(deps: JobDeps, caller: string, body: unknown): Promise<{ agent: string }> {
  const slug = typeof (body as { agente?: unknown })?.agente === 'string' && SLUG.test((body as { agente: string }).agente) ? (body as { agente: string }).agente : null;
  const agent = await deps.jobs.agentByIdentity(caller);
  if (agent) return { agent: agent.name };
  await noteStray(deps, caller, slug);
  throw new Refusal(403, 'not_in_ghostaff', 'no agent row names this account: import it into Ghostaff before it runs');
}

/**
 * What a run on our runner holds only while it goes, taken back when it reports or pauses: its tokens in our record
 * store and its emulator. Never throws: the tick sweeps what this could not.
 */
async function endRun(runner: RunnerDeps, run: RunRecord): Promise<void> {
  await endRecordAccess(runner, run.orgId, run.agentId, run.id).catch((e) => log.error('engine.run.recordAccess.end.failed', { runId: run.id, error: e }));
  if (runner.emulators) await endEmulator(runner.emulators, run.id).catch((e) => log.error('engine.run.emulator.end.failed', { runId: run.id, error: e }));
}

/**
 * A job's report at the end of a run. `caller` is the service account the
 * Google ID token proved; it has to be the one registered for the run's agent.
 * Our runner's one account runs every organisation's agents, so it reports
 * only for a run it names, with that run's nonce.
 */
export async function reportRun(chat: ChatDeps, deps: JobDeps, caller: string, body: unknown): Promise<{ run: string; threadId: string | null }> {
  const report = readReport(body);
  const ours = !!deps.runner && caller === deps.runner.job.identity.toLowerCase();
  const reporter = ours ? await runnerReporter(chat, deps, report.run, report.nonce) : null;
  const agent = reporter?.agent ?? (await deps.jobs.agentByIdentity(caller));
  if (!agent) {
    await noteStray(deps, caller, null);
    throw new Refusal(403, 'not_allowed', 'no agent reports as this account');
  }

  let run: RunRecord;
  if (reporter) {
    if (reporter.run.state !== 'running') {
      // Ended without it, as when its organisation closed: what it was lent is taken back all the same.
      if (deps.runner) await endRun(deps.runner, reporter.run);
      return { run: reporter.run.id, threadId: null };
    }
    run = reporter.run;
  } else if (report.run) {
    const found = await deps.jobs.run(report.run);
    if (!found || found.agentId !== agent.id) throw new Refusal(403, 'not_allowed', 'not this agent’s run');
    if (found.state !== 'running') return { run: found.id, threadId: null }; // a retry of a report already taken
    run = found;
  } else {
    // A run its timetable started: nobody was waiting for it.
    const id = await deps.jobs.startRun({ orgId: agent.orgId, agentId: agent.id, origin: 'schedule', requestedBy: null, threadId: null, messageId: null });
    run = { id, orgId: agent.orgId, agentId: agent.id, origin: 'schedule', state: 'running', threadId: null, messageId: null };
  }

  // Stopped at its subscription's limit, or refused by Anthropic before any work: it pauses or moves to the
  // next subscription by itself (runResume.ts), with the subscription marked first, so the next execution takes another.
  const now = deps.runner?.now ? deps.runner.now() : new Date();
  const stoppedByAccount = !!reporter && !report.ok && (atLimit(report.usage?.limits, now) || report.refused);
  if (stoppedByAccount) {
    await recordRunUse(chat, agent, run, report, now);
    if (await pauseAtLimit(chat, deps, agent, run, report)) {
      if (deps.runner) {
        await endRun(deps.runner, run);
      }
      return { run: run.id, threadId: null };
    }
  }

  // Refused and not started again: what it means here, then what Anthropic said.
  // A failed run's «SIN NOVEDAD» explains nothing: it says only that it could not finish.
  const words = report.ok || !report.text || !tellsNothing(report.text) ? report.text : null;
  const why = report.refused && !report.ok ? [await refusedText(chat, deps, run), words].filter(Boolean).join('\n\n') : words;
  const said = report.ok ? (report.text ?? 'He acabado sin nada que contar.') : `No he podido acabar.${why ? `\n\n${why}` : ''}`;
  const text = [said, ...decisionLines(report.decisions)].join('\n');
  // Whether its words are news; what it left in its outbox always is (phone-first-replies.md), posted after them.
  const told = !isTrialRun(run) && (!report.ok || report.noteworthy || report.decisions.length > 0);
  const outbox = reporter && deps.outbox ? await deps.outbox.list(run.id).catch(() => []) : [];
  const noteworthy = told || outbox.length > 0;

  const took = await deps.jobs.finishRun(run.id, {
    state: report.ok ? 'done' : 'failed',
    // Its card in Equipo shows it: the level is the chat's, taken out of the message by the database.
    summary: report.ok && report.text ? withoutPing(report.text) : report.ok ? report.text : why,
    headline: report.ok ? report.headline : null,
    noteworthy,
    decisionsOpened: report.decisions.length,
    turns: report.turns,
    ending: report.ending,
    pushedWork: report.pushedWork,
    pushedCode: report.pushedCode,
    nothingWhy: report.ok && looksForWork(run.origin) ? report.nothingWhy : null,
  });
  if (!took) return { run: run.id, threadId: null }; // another copy of this report got there first
  if (reporter && deps.runner) {
    await endRun(deps.runner, run);
  }
  if (reporter && !stoppedByAccount) await recordRunUse(chat, agent, run, report, now);

  const cards = reporter && deps.runner ? await keyAsks(deps.runner, agent) : [];
  const { threadId, messageId } = await postReport(chat, deps, agent, run, { text, ok: report.ok, told, outbox, cards });
  // The decisions it opened, in the inbox now rather than at the next tick. After the answer, which never waits on it:
  // a sync reads the whole record through the host's API (11–24 s on Órdago's GitHub, beta 2026-11-30).
  await deps.syncOrg(agent.orgId).catch((e) => log.error('engine.run.report.sync.failed', { orgId: agent.orgId, error: e }));
  if (messageId && report.decisions.length) {
    const lines = decisionLines(report.decisions).join('\n');
    try {
      if (!(await deps.jobs.attachDecisions(messageId, agent.orgId, report.decisions, lines))) {
        log.warn('engine.run.decisionCards.missing', { runId: run.id, decisions: report.decisions.map((d) => d.id) });
      }
    } catch (e) {
      // Its message keeps naming them, and they are in Decisiones.
      log.error('engine.run.decisionCards.failed', { runId: run.id, error: e });
    }
  }
  return { run: run.id, threadId };
}

/**
 * A card under the run's words for each key the agent's row names that the organisation has no live value for
 * (secrets-from-the-app.md, slice 3): it opens the secure field with that name, and the next run gets it. Only
 * where the words are posted anyway, so a quiet run adds no message. A failed read costs the cards, never the report.
 */
async function keyAsks(runner: RunnerDeps, agent: ChatAgent): Promise<KeyAskPart[]> {
  try {
    const row = await runner.store.runnerAgent(agent.id);
    const names = [...new Set(Object.values(row?.secrets ?? {}))].sort();
    if (!names.length) return [];
    // Only those a run would be given: storing one of a maker Ghostaff doesn't know would change nothing.
    const makers = await keyMakers(runner, agent.orgId, names);
    const missing = await runner.store.missingKeys(agent.orgId, names.filter((n) => makers.has(n)));
    return missing.map((k) => ({ type: 'key_ask', name: k.name, label: k.label }));
  } catch (e) {
    log.error('engine.run.keyAsks.read.failed', { agentId: agent.id, error: e });
    return [];
  }
}

/** Where a finished run's words land (jobs.ts header), with what it left in its outbox: the message, and the thread a person waits in, if any. */
async function postReport(
  chat: ChatDeps,
  deps: JobDeps,
  agent: ChatAgent,
  run: RunRecord,
  r: { text: string; ok: boolean; told: boolean; outbox: OutboxItem[]; cards: KeyAskPart[] },
): Promise<{ threadId: string | null; messageId: string | null }> {
  const { text, told, outbox, cards } = r;
  const postFiles = () => (outbox.length ? postOutbox(deps, agent, run.id, outbox) : Promise.resolve(0));
  if (run.messageId && run.threadId) {
    // A routine with nothing to tell leaves nothing in the chat (agent-routines.md), but its outbox.
    if (run.routineId && r.ok && !told) {
      await chat.chat.deleteMessage(run.messageId).catch((e) => log.error('engine.routine.quietAnswer.remove.failed', { runId: run.id, error: e }));
      await postFiles();
      return { threadId: null, messageId: null };
    }
    await chat.chat.updateReply(run.messageId, { text, cards, state: r.ok ? 'done' : 'failed', steps: [step('Trabajando en ello'), step('Hecho', 'done')] });
    await postFiles();
    await chat.chat.touchThread(run.threadId).catch(() => {});
    return { threadId: run.threadId, messageId: run.messageId };
  }
  if (run.brief && run.threadId) {
    // Launched by the main agent from a chat it left free (delegation.ts): the answer is a new message there.
    // It answers whoever asked for it there: they are told it is done (agent-pings.md).
    const messageId = await deps.jobs.postInThread(run.threadId, agent, text, cards, run.requestedBy ?? null, run.askedMessage ?? null);
    await postFiles();
    return { threadId: run.threadId, messageId };
  }
  const messageId = told ? await deps.jobs.postToAgentChat(agent, text, cards) : null;
  await postFiles();
  return { threadId: null, messageId };
}

/**
 * How long a legacy job may run before the engine stops waiting: the longest job's timeout (3 h, Desarrollo) times
 * its two attempts, with room. A job that fails on its own reports it (ghostaff-ai/agents' arranque); this is only
 * for one that was killed. A run on our runner has its own deadline instead, from its agent's timeout (runner.ts).
 */
export const RUN_DEADLINE_MS = 8 * 3600_000;

/**
 * Runs whose job died without reporting (killed, out of memory, a crash in
 * the runner itself) are closed on the tick, so a thread does not wait forever.
 */
/** What a run launched from a chat says there when its job died without reporting. */
export const CUT_SHORT_BRIEF = 'No he podido acabar el encargo: el trabajo se cortó sin terminar. Vuelve a pedírmelo.';

export async function expireRuns(chat: ChatDeps, deps: JobDeps, now: Date = new Date()): Promise<number> {
  const stale = await deps.jobs.staleRuns(new Date(now.getTime() - RUN_DEADLINE_MS), now);
  for (const r of stale) {
    if (!(await deps.jobs.finishRun(r.id, { state: 'failed', summary: null, noteworthy: true, decisionsOpened: 0 }))) continue;
    await dropOutbox(deps, r.id).catch((e) => log.error('engine.run.outbox.remove.failed', { runId: r.id, error: e }));
    if (r.messageId) {
      await chat.chat
        .updateReply(r.messageId, { text: 'No he podido acabar: el trabajo se cortó sin terminar. Vuelve a pedírmelo.', state: 'failed' })
        .catch(() => {});
    } else if (r.brief && r.threadId) {
      const agent = await chat.chat.agent(r.agentId).catch(() => null);
      if (agent) await deps.jobs.postInThread(r.threadId, agent, CUT_SHORT_BRIEF, [], null, r.askedMessage ?? null).catch(() => {});
    }
  }
  return stale.length;
}
