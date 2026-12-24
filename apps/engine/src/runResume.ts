// A limit never stops a run on our runner (docs/decisions/multiple-ai-accounts.md, «A limit never
// stops a run»).
//
// When Claude Code reaches its subscription's 5-hour or weekly limit, the runner saves what the run had
// before it reports: Claude Code's conversation (its session files, redacted) and, for the record and each
// repo it writes, what it had not pushed (a git bundle of a snapshot commit). It sends that to
// POST /runs/:id/resume-state, kept in the private bucket `run-transcripts` beside the transcripts.
//
// Its report then pauses the run instead of failing it. The run stays `running`, so its agent still does one
// thing at a time, with a new nonce hash nobody holds (a copy of the report sent again is refused):
// - another subscription of the organisation has use left: it starts again at once, on that one
//   (pickAccount takes the ones at a limit last);
// - Anthropic refused its subscription before it did anything (a revoked token, access turned off): the same,
//   once that subscription is marked refused, which pickAccount then skips for REFUSED_RETRY_MS. With no
//   other subscription left, it fails saying so (ACCOUNTS_REFUSED);
// - its AI key was refused, its credit spent, even halfway: the same, as a credit runs out in the middle of some
//   job. The runner saved its files but no conversation (each harness keeps its own), so it starts over, told so;
// - every one is at a limit: it waits until the first resets, and says so where people wait for it. On each
//   tick it starts as soon as any subscription is free, so a new sign-in in Conexiones frees it at once.
// The next execution fetches its spec again (fresh tokens, the subscription with use left) and the saved
// state (POST /runs/:id/resume-state/read), and carries on the same conversation with RESUME_PROMPT. Without
// a saved state, it starts over, told that an earlier go stopped halfway (RESUMED_AFRESH).

import { randomBytes } from 'node:crypto';
import { atLimit, type Limits } from '@ghostaff/shared';
import type { ChatAgent, ChatDeps } from './chat';
import { Refusal } from './connections';
import { type JobDeps, refusedBeforeWork, type RunRecord, type RunReport } from './jobs';
import { DEADLINE_MARGIN_SECONDS, failRun, GONE, hashNonce, jobFor, isTrialRun, pickAccount, type RunnerDeps } from './runner';
import { bucket, workingRun } from './transcripts';
import { log } from './log';
import { step } from './tools';

/** How many times one run may pause before it ends: past this, something other than use is wrong. */
export const MAX_RESUMES = 8;
/** When a limit says it is reached but not when it resets: look again after this. */
const UNKNOWN_RESET_MS = 30 * 60_000;
/** Started this long after a reset, so the subscription has its use back. */
const AFTER_RESET_MS = 60_000;
/** A launch that failed is tried again on the next tick that finds a subscription free, at the latest this long on. */
const RETRY_LAUNCH_MS = 5 * 60_000;
/** The biggest saved state taken: the bucket's own limit, as for a transcript. */
export const MAX_RESUME_STATE_BYTES = 20 * 1024 * 1024;

const now = (runner: RunnerDeps) => (runner.now ? runner.now() : new Date());

/**
 * When a run can carry on, from the organisation's subscriptions' limits: null when one has use left now;
 * otherwise when the first one is free again, and whether that wait is a weekly limit's.
 */
export function freeAt(subscriptions: Limits[], at: Date): { at: Date; weekly: boolean } | null {
  let first: { at: number; weekly: boolean } | null = null;
  for (const l of subscriptions) {
    if (!atLimit(l, at)) return null;
    const reached = (
      [
        [l.fiveHour, false],
        [l.sevenDay, true],
      ] as const
    ).filter(([w]) => w?.status === 'rejected' && (!w.resetsAt || Date.parse(w.resetsAt) > at.getTime()));
    // Free once every limit it reached has reset.
    const free = Math.max(...reached.map(([w]) => (w?.resetsAt ? Date.parse(w.resetsAt) : at.getTime() + UNKNOWN_RESET_MS)));
    const weekly = reached.some(([, isWeekly]) => isWeekly);
    if (!first || free < first.at) first = { at: free, weekly };
  }
  return first ? { at: new Date(first.at + AFTER_RESET_MS), weekly: first.weekly } : null;
}

const madridDay = (d: Date) => d.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' });

/** When a paused run carries on, as people read it: «a las 15:41», «mañana a las 9:01», «el jueves a las 22:01». */
export function whenText(at: Date, from: Date): string {
  const time = at.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
  if (madridDay(at) === madridDay(from)) return `a las ${time}`;
  if (madridDay(at) === madridDay(new Date(from.getTime() + 86_400_000))) return `mañana a las ${time}`;
  const day = at.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long' });
  return `el ${day} a las ${time}`;
}

/** What a paused run says where people wait for it. */
export function pausedText(free: { at: Date; weekly: boolean }, from: Date): string {
  const when = whenText(free.at, from);
  return free.weekly
    ? `En pausa: las cuentas de Claude de la organización han llegado a su límite semanal. Sigo ${when}, sin que tengas que hacer nada. ` +
        'Si alguien propietario añade otra cuenta de Claude en Conexiones, sigo en cuanto esté.'
    : `En pausa: la cuenta de Claude ha llegado a su límite de uso. Sigo ${when}, sin que tengas que hacer nada.`;
}

/** What a run's waiting message says once it carries on. */
export const CARRYING_ON = 'Sigo con ello: tardo unos minutos';

/** Whether the run worked on an AI key, which is refused when its credit is spent, and not on a subscription. */
async function workedOnKey(chat: ChatDeps, run: RunRecord): Promise<boolean> {
  const account = (await chat.chat.aiAccounts(run.orgId)).find((a) => a.id === run.connectionId);
  return !!account && account.provider !== 'claude';
}

/**
 * At a run's report: when it stopped at its subscription's limit, pauses it instead of failing it and starts it
 * again now or later. Likewise when its account was refused (marked so by now, jobs.ts), a subscription before it did
 * anything or a key at any point, as long as the organisation has another to move to. False when the report is not that (or the
 * run paused too often, or no subscription is left): it ends as any other.
 */
export async function pauseAtLimit(
  chat: ChatDeps,
  deps: JobDeps,
  agent: ChatAgent,
  run: RunRecord,
  report: RunReport,
): Promise<boolean> {
  const runner = deps.runner;
  if (!runner || report.ok || !run.nonceHash || isTrialRun(run)) return false;
  const at = now(runner);
  if ((run.resumes ?? 0) >= MAX_RESUMES) return false;
  if (!atLimit(report.usage?.limits, at)) {
    // Refused: without the account it worked on marked, the next execution could take it again.
    if (!report.refused || !run.connectionId) return false;
    if (!refusedBeforeWork(report) && !(await workedOnKey(chat, run))) return false;
    const next = await pickAccount(chat, runner, run.orgId, run.agentId);
    if ('why' in next || next.id === run.connectionId) return false;
  }
  const free = freeAt(await runner.store.subscriptionLimits(run.orgId), at);
  // Nobody holds this nonce: the execution that reported is done, and the next one gets its own.
  const paused = await runner.store.pauseRun(
    run.id,
    { nonceHash: run.nonceHash, resumes: run.resumes ?? 0 },
    { resumeAt: free?.at ?? at, nonceHash: hashNonce(randomBytes(32).toString('base64url')) },
  );
  if (!paused) return true; // another copy of this report paused it first
  if (!free) {
    await resumeRun(chat, deps, { ...run, nonceHash: null, resumes: (run.resumes ?? 0) + 1, resumeAt: at.toISOString() });
    return true;
  }
  await tellPaused(chat, deps, agent, run, free, at, true);
  return true;
}

/**
 * Says a run is paused where people wait for it: its message in the thread; for a run launched from a chat
 * it left free (delegation.ts), once there; for a run nobody waits for, only a weekly wait, once, in the
 * agent's chat, as only an owner can shorten it.
 */
async function tellPaused(chat: ChatDeps, deps: JobDeps, agent: ChatAgent, run: RunRecord, free: { at: Date; weekly: boolean }, at: Date, first: boolean) {
  const said = pausedText(free, at);
  try {
    // A step is shown with «…» after it (StatusLine): without its final full stop.
    if (run.messageId) await chat.chat.updateReply(run.messageId, { steps: [step(said.replace(/\.$/, ''), 'paused')] });
    else if (!first) return;
    else if (run.brief && run.threadId) await deps.jobs.postInThread(run.threadId, agent, said, [], null, run.askedMessage ?? null);
    else if (free.weekly) await deps.jobs.postToAgentChat(agent, said);
  } catch (e) {
    log.error('engine.run.pause.notify.failed', { error: e });
  }
}

/**
 * Starts a paused run again: a new nonce, its spec to fetch again, its timeout from now. False when another
 * tick took it first, or the launch failed (tried again on a later tick).
 */
async function resumeRun(chat: ChatDeps, deps: JobDeps, run: RunRecord): Promise<boolean> {
  const runner = deps.runner;
  if (!runner) return false;
  const agent = await runner.store.runnerAgent(run.agentId);
  const pausedHash = run.nonceHash ?? (await deps.jobs.run(run.id))?.nonceHash;
  if (!pausedHash) return false;
  if (!agent || agent.orgId !== run.orgId) {
    const chatAgent = await chat.chat.agent(run.agentId);
    if (await runner.store.claimResume(run.id, { nonceHash: pausedHash }, { nonceHash: pausedHash, deadlineAt: now(runner).toISOString() })) {
      if (chatAgent) await failRun(chat, deps, run, chatAgent, GONE);
      else await deps.jobs.finishRun(run.id, { state: 'failed', summary: GONE, noteworthy: false, decisionsOpened: 0 }).catch(() => false);
    }
    return false;
  }
  const nonce = randomBytes(32).toString('base64url');
  const at = now(runner);
  const deadlineAt = new Date(at.getTime() + (agent.timeoutSeconds + DEADLINE_MARGIN_SECONDS) * 1000).toISOString();
  if (!(await runner.store.claimResume(run.id, { nonceHash: pausedHash }, { nonceHash: hashNonce(nonce), deadlineAt }))) return false;
  try {
    await deps.launch(
      jobFor(runner, agent.size),
      { GHOSTAFF_RUN: run.id, GHOSTAFF_NONCE: nonce, ENGINE_URL: runner.engineUrl },
      { timeoutSeconds: agent.timeoutSeconds },
    );
  } catch (e) {
    log.error('engine.run.resume.start.failed', { runId: run.id, error: e });
    await runner.store.waitUntil(run.id, new Date(at.getTime() + RETRY_LAUNCH_MS)).catch(() => {});
    return false;
  }
  if (run.messageId) await chat.chat.updateReply(run.messageId, { steps: [step(CARRYING_ON)] }).catch(() => {});
  return true;
}

/**
 * On the tick: starts again every paused run that can carry on, as soon as any subscription of its
 * organisation has use left; moves the wait of one whose subscriptions reset later than it thought. Never throws.
 */
export async function resumeDue(chat: ChatDeps, deps: JobDeps): Promise<number> {
  const runner = deps.runner;
  if (!runner) return 0;
  let started = 0;
  try {
    for (const run of await runner.store.pausedRuns()) {
      const at = now(runner);
      try {
        const free = freeAt(await runner.store.subscriptionLimits(run.orgId), at);
        if (free && free.at.getTime() > at.getTime()) {
          const was = run.resumeAt ? Date.parse(run.resumeAt) : 0;
          if (Math.abs(free.at.getTime() - was) > AFTER_RESET_MS) {
            await runner.store.waitUntil(run.id, free.at);
            const agent = await chat.chat.agent(run.agentId);
            if (agent) await tellPaused(chat, deps, agent, run, free, at, false);
          }
          continue;
        }
        if (await resumeRun(chat, deps, run)) started += 1;
      } catch (e) {
        log.error('engine.run.resume.check.failed', { runId: run.id, error: e });
      }
    }
  } catch (e) {
    log.error('engine.run.resume.list.failed', { error: e });
  }
  return started;
}

const resumeStatePath = (run: Pick<RunRecord, 'id' | 'orgId' | 'agentId' | 'resumes'>) =>
  `${run.orgId}/${run.agentId}/${run.id}.resume-${(run.resumes ?? 0) + 1}.tar.gz`;

/** POST /runs/:id/resume-state: what the run had when it reached its limit, gzipped, before it reports. */
export async function receiveResumeState(deps: JobDeps, caller: string | null, runId: string, nonce: unknown, gz: Uint8Array): Promise<{ path: string }> {
  const { runner, run } = await workingRun(deps, caller, runId, nonce);
  const store = bucket(runner);
  if (gz.byteLength < 18 || gz[0] !== 0x1f || gz[1] !== 0x8b) throw new Refusal(400, 'bad_request', 'a saved state is gzip');
  if (gz.byteLength > MAX_RESUME_STATE_BYTES) throw new Refusal(413, 'too_big', 'the saved state is too big');
  if ((run.resumes ?? 0) >= MAX_RESUMES) throw new Refusal(409, 'too_many', 'this run will not be started again');
  const path = resumeStatePath(run);
  try {
    await store.put(path, gz);
  } catch (e) {
    log.error('engine.run.resumeState.store.failed', { runId: run.id, error: e });
    throw new Refusal(409, 'not_stored', 'the saved state was not stored (sent already?)');
  }
  await runner.store.setResumePath(run.id, path);
  return { path };
}

/** POST /runs/:id/resume-state/read: the state a run started again carries on from, gzipped as stored. */
export async function readResumeState(deps: JobDeps, caller: string | null, runId: string, nonce: unknown): Promise<Uint8Array> {
  const { runner, run } = await workingRun(deps, caller, runId, nonce);
  const gz = run.resumePath && (run.resumes ?? 0) > 0 ? await bucket(runner).get(run.resumePath) : null;
  if (!gz) throw new Refusal(404, 'no_state', 'this run has no saved state');
  return gz;
}
