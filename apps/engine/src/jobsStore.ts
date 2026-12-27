// Jobs' database side and their launcher: Supabase with the service role, and
// Cloud Run's API as the engine's own service account, which Órdago's project
// lets start each agent's job (`lanzan` in ghostaff-ai/agents' proyecto.yaml).

import { type DecisionPart, type KeyFacts, limitsFromRow, type MessagePart, secretLabelFromName, type SkippedBlock } from '@ghostaff/shared';
import type { AgentRepo, AgentSecrets } from '@ghostaff/shared/record';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GoogleAuth } from 'google-auth-library';
import type { Card, ChatAgent } from './chat';
import { type JobStore, type LaunchJob, RunBusy, type RunRecord } from './jobs';
import { avisosFromRows } from './ping';
import { MAIN_AGENT_RUN, type RunnerAgent, type RunnerStore } from './runner';
import type { SpareStore } from './spareCredit';
import { type PhotoState, unreadable, widgetsNow } from './widgetCare';
import { AGENTS_MAY_WORK, openOrg, ORG_IS_OPEN, workingOrg } from './openOrgs';

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

const AGENT = 'id, org_id, name, ghost, department, runner';
const toAgent = (r: Record<string, string>): ChatAgent => ({
  id: r.id!,
  orgId: r.org_id!,
  name: r.name!,
  ghost: r.ghost as ChatAgent['ghost'],
  department: r.department!,
  runner: r.runner as ChatAgent['runner'],
});

const RUN = 'id, org_id, agent_id, origin, state, thread_id, message_id, requested_by, asked_message, nonce_hash, spec_fetched_at, connection_id, routine_id, transcript_path, brief, resumes, resume_at, resume_path';
const toRun = (r: Record<string, string | null>): RunRecord => ({
  id: r.id!,
  orgId: r.org_id!,
  agentId: r.agent_id!,
  origin: r.origin as RunRecord['origin'],
  state: r.state as RunRecord['state'],
  threadId: r.thread_id ?? null,
  messageId: r.message_id ?? null,
  requestedBy: r.requested_by ?? null,
  askedMessage: r.asked_message ?? null,
  nonceHash: r.nonce_hash ?? null,
  specFetched: !!r.spec_fetched_at,
  connectionId: r.connection_id ?? null,
  routineId: r.routine_id ?? null,
  transcriptPath: r.transcript_path ?? null,
  brief: r.brief ?? null,
  resumes: Number(r.resumes ?? 0),
  resumeAt: r.resume_at ?? null,
  resumePath: r.resume_path ?? null,
});

/** `afterAgentWrite` runs after each post of agent messages, as in `supabaseChatStore`. */
export function supabaseJobStore(admin: SupabaseClient, opts: { afterAgentWrite?: () => void } = {}): JobStore {
  /** The posted message's cards under its text: the posting functions take only text. */
  const withCards = async (id: string, text: string, cards: Card[]) => {
    if (!cards.length) return;
    check(await admin.from('messages').update({ parts: [{ type: 'text', text }, ...cards] }).eq('id', id));
  };
  return {
    async job(agentId) {
      const r = check(
        await admin.from('agents').select('runner, job_project, job_region, job_name, job_identity').eq('id', agentId).maybeSingle(),
      );
      return r?.runner === 'ordago_job' ? { project: r.job_project, region: r.job_region, name: r.job_name, identity: r.job_identity } : null;
    },
    async noteStray(email, slug) {
      check(await admin.rpc('note_stray_job', { caller: email, slug }));
    },
    async agentByIdentity(email) {
      const r = check(
        await admin.from('agents').select(`${AGENT}, ${openOrg('agents')}`).is(...ORG_IS_OPEN).eq('job_identity', email.toLowerCase()).eq('runner', 'ordago_job').maybeSingle(),
      );
      return r ? toAgent(r as unknown as Record<string, string>) : null;
    },
    async startRun(x) {
      const res = await admin
        .from('agent_runs')
        .insert({
          org_id: x.orgId,
          agent_id: x.agentId,
          origin: x.origin,
          requested_by: x.requestedBy,
          asked_message: x.askedMessage ?? null,
          answered_by: x.answeredBy ?? null,
          thread_id: x.threadId,
          message_id: x.messageId,
          nonce_hash: x.nonceHash ?? null,
          routine_id: x.routineId ?? null,
          deadline_at: x.deadlineAt ?? null,
          brief: x.brief ?? null,
          connection_id: x.connectionId ?? null,
        })
        .select('id')
        .single();
      // One run of an agent on our runner at a time (20261127200000_runner_limits.sql).
      if ((res.error as { code?: string; message?: string } | null)?.code === '23505' && res.error?.message.includes('agent_runs_one_running')) {
        throw new RunBusy();
      }
      return (check(res) as { id: string }).id;
    },
    async run(id) {
      const r = check(await admin.from('agent_runs').select(RUN).eq('id', id).maybeSingle());
      return r ? toRun(r) : null;
    },
    async finishRun(id, p) {
      const rows = check(
        await admin
          .from('agent_runs')
          .update({
            state: p.state,
            summary: p.summary?.slice(0, 20_000) ?? null,
            ...(p.headline ? { headline: p.headline } : {}),
            noteworthy: p.noteworthy,
            decisions_opened: p.decisionsOpened,
            finished_at: new Date().toISOString(),
            ...(p.turns != null ? { turns: p.turns } : {}),
            ...(p.ending ? { ending: p.ending } : {}),
            ...(p.pushedWork ? { pushed_work: true } : {}),
            ...(p.pushedCode ? { pushed_code: true } : {}),
            ...(p.nothingWhy ? { nothing_why: p.nothingWhy } : {}),
          })
          .eq('id', id)
          .eq('state', 'running')
          .select('id'),
      );
      return (rows ?? []).length > 0;
    },
    async staleRuns(before, now) {
      const rows = check(
        await admin
          .from('agent_runs')
          .select('id, org_id, agent_id, origin, state, thread_id, message_id, asked_message, brief')
          .eq('state', 'running')
          // A run paused at its subscription's limit did not die: the tick starts it again (runResume.ts).
          .is('resume_at', null)
          .or(`deadline_at.lt.${now.toISOString()},and(deadline_at.is.null,started_at.lt.${before.toISOString()})`)
          .limit(100),
      ) ?? [];
      return rows.map((r) => ({
        id: r.id,
        orgId: r.org_id,
        agentId: r.agent_id,
        origin: r.origin,
        state: r.state,
        threadId: r.thread_id,
        messageId: r.message_id,
        askedMessage: r.asked_message,
        brief: r.brief,
      }));
    },
    async postToAgentChat(agent, text, cards = []) {
      const id = check(await admin.rpc('post_to_agent_chat', { target_agent: agent.id, body: text })) as string;
      await withCards(id, text, cards);
      opts.afterAgentWrite?.();
      return id;
    },
    async attachDecisions(messageId, orgId, decisions, lines) {
      const rows = (check(await admin.from('decisions').select('id, record_id').eq('org_id', orgId).in('record_id', decisions.map((d) => d.id))) ?? []) as Array<{ id: string; record_id: string }>;
      const rowOf = new Map(rows.map((r) => [r.record_id, r.id]));
      if (decisions.some((d) => !rowOf.has(d.id))) return false;
      const message = check(await admin.from('messages').select('parts').eq('id', messageId).maybeSingle()) as { parts: MessagePart[] } | null;
      if (!message) return false;
      // The database takes the level out of the text and trims it (messages_take_ping): the lines are found, not assumed.
      const parts = message.parts.map((p) => (p.type === 'text' && typeof p.text === 'string' ? { ...p, text: p.text.replace(lines.trim(), '').trim() } : p));
      const cards: DecisionPart[] = decisions.map((d) => ({ type: 'decision', decisionId: rowOf.get(d.id)!, question: d.question }));
      check(await admin.from('messages').update({ parts: [...parts, ...cards] }).eq('id', messageId));
      return true;
    },
    async postInThread(threadId, agent, text, cards = [], asker = null, asked = null) {
      const id = check(
        asked
          ? await admin.rpc('post_in_thread_replying', { target_thread: threadId, target_agent: agent.id, body: text, asker, asked })
          : asker
          ? await admin.rpc('post_in_thread_answering', { target_thread: threadId, target_agent: agent.id, body: text, asker })
          : await admin.rpc('post_in_thread', { target_thread: threadId, target_agent: agent.id, body: text }),
      ) as string;
      await withCards(id, text, cards);
      opts.afterAgentWrite?.();
      return id;
    },
  };
}

const RUNNER_AGENT =
  'id, org_id, slug, name, description, task, task_in_record, repos, secrets, model, tools, max_turns, schedule, last_scheduled_at, reads_org_runs, ' +
  'timeout_seconds, size, max_runs_per_day, ci_repo, max_ci_queued, is_main, browser, emulator, record_paths, company_paths, google_access, agent_avisos(key, label, created_at)';
/** Who runs on our runner: its own agents, and the organisation's main agent whatever its runner (direccion-main-agent.md). */
const ON_RUNNER = 'runner.eq.ghostaff,is_main.eq.true';
type RunnerAgentRow = {
  id: string;
  org_id: string;
  slug: string | null;
  name: string;
  description: string | null;
  task: string | null;
  task_in_record: boolean;
  repos: AgentRepo[] | null;
  secrets: AgentSecrets | null;
  model: string | null;
  tools: string[] | null;
  max_turns: number | null;
  schedule: string | null;
  last_scheduled_at: string | null;
  reads_org_runs: boolean | null;
  timeout_seconds: number;
  size: RunnerAgent['size'];
  max_runs_per_day: number | null;
  ci_repo: string | null;
  max_ci_queued: number | null;
  is_main: boolean | null;
  browser?: boolean | null;
  emulator?: boolean | null;
  record_paths?: string[] | null;
  company_paths?: string[] | null;
  google_access: RunnerAgent['googleAccess'];
  agent_avisos?: Array<{ key: string; label: string; created_at: string }> | null;
};
// A main agent that only answered in chat has no runner fields: it runs with MAIN_AGENT_RUN's.
const toRunnerAgent = (r: RunnerAgentRow): RunnerAgent => ({
  id: r.id,
  orgId: r.org_id,
  slug: r.slug ?? r.id,
  name: r.name,
  description: r.description,
  task: r.task ?? (r.is_main ? MAIN_AGENT_RUN.task : ''),
  taskInRecord: r.task_in_record ?? false,
  repos: r.repos ?? [],
  secrets: r.secrets ?? {},
  model: r.model ?? MAIN_AGENT_RUN.model,
  tools: r.tools ?? (r.is_main ? [...MAIN_AGENT_RUN.tools] : []),
  maxTurns: r.max_turns ?? MAIN_AGENT_RUN.maxTurns,
  schedule: r.schedule,
  lastScheduledAt: r.last_scheduled_at,
  // The main agent reads every run of its organisation (direccion-main-agent.md).
  readsOrgRuns: (r.reads_org_runs ?? false) || !!r.is_main,
  isMain: !!r.is_main,
  timeoutSeconds: r.timeout_seconds,
  size: r.size,
  maxRunsPerDay: r.max_runs_per_day,
  ci: r.ci_repo && r.max_ci_queued != null ? { repo: r.ci_repo, maxQueued: r.max_ci_queued } : null,
  avisos: avisosFromRows(r.agent_avisos),
  browser: !!r.browser,
  emulator: !!r.emulator,
  recordPaths: r.record_paths ?? null,
  companyPaths: r.company_paths ?? [],
  googleAccess: r.google_access,
});

/** Our runner's database side (runner.ts), with the service role. */
export function supabaseRunnerStore(admin: SupabaseClient): RunnerStore {
  return {
    async noteSecrets(orgId, used, missing) {
      const now = new Date().toISOString();
      // Only rows with a stored value: a member's first value, still waiting, is not what the run missed.
      if (used.length) check(await admin.from('org_secrets').update({ last_used_at: now, status: 'ok' }).eq('org_id', orgId).in('name', used).select('id'));
      if (missing.length)
        check(await admin.from('org_secrets').update({ status: 'missing' }).eq('org_id', orgId).in('name', missing).not('stored_at', 'is', null).select('id'));
    },
    async keyFacts(orgId, names) {
      return check(await admin.from('org_secrets').select('name, label, maker').eq('org_id', orgId).in('name', names).returns<KeyFacts[]>()) ?? [];
    },
    async missingKeys(orgId, names) {
      if (!names.length) return [];
      const rows =
        check(
          await admin
            .from('org_secrets')
            .select('name, label, stored_at, status')
            .eq('org_id', orgId)
            .in('name', names)
            .returns<{ name: string; label: string; stored_at: string | null; status: 'ok' | 'missing' }[]>(),
        ) ?? [];
      return names.flatMap((name) => {
        const row = rows.find((r) => r.name === name);
        if (row && row.stored_at !== null && row.status === 'ok') return [];
        return [{ name, label: row?.label ?? secretLabelFromName(name) }];
      });
    },
    async unreadFiles(agentId) {
      type Row = { skipped: SkippedBlock[] | null; error: string | null };
      type Named = Row & { name: string };
      const [photo, trays, collections, decisions] = await Promise.all([
        admin.from('agent_photos').select('skipped, error, drawn_blocks, drawn_proposal, updated_at').eq('agent_id', agentId).maybeSingle<Row & PhotoState>(),
        admin.from('trays').select('name, skipped, error').eq('agent_id', agentId).order('name').returns<Named[]>(),
        admin.from('collections').select('name, skipped, error').eq('agent_id', agentId).order('name').returns<Named[]>(),
        admin.from('decision_problems').select('record_id, reason').eq('agent_id', agentId).order('record_id').returns<{ record_id: string; reason: string }[]>(),
      ]);
      const file = <T extends Row>(r: T) => ({ ...r, skipped: r.skipped ?? [] });
      const p = check(photo);
      return {
        photo: p ? { skipped: p.skipped ?? [], error: p.error } : null,
        widgets: !p ? null : unreadable(p) ? 'unread' : widgetsNow(p),
        trays: (check(trays) ?? []).map(file),
        collections: (check(collections) ?? []).map(file),
        decisions: (check(decisions) ?? []).map((d) => ({ recordId: d.record_id, reason: d.reason })),
      };
    },
    async runnerAgent(agentId) {
      const r = check(await admin.from('agents').select(RUNNER_AGENT).eq('id', agentId).or(ON_RUNNER).maybeSingle<RunnerAgentRow>());
      return r ? toRunnerAgent(r) : null;
    },
    async scheduledAgents() {
      const rows = check(
        await admin.from('agents').select(`${RUNNER_AGENT}, ${workingOrg('agents')}`).is(...AGENTS_MAY_WORK).or(ON_RUNNER).not('schedule', 'is', null).returns<RunnerAgentRow[]>(),
      );
      return (rows ?? []).map(toRunnerAgent);
    },
    async claimSchedule(agentId, prev, to) {
      // Compare-and-set: only the tick that still sees `prev` moves it.
      const q = admin.from('agents').update({ last_scheduled_at: to.toISOString() }).eq('id', agentId).or(ON_RUNNER);
      const rows = check(await (prev === null ? q.is('last_scheduled_at', null) : q.eq('last_scheduled_at', prev)).select('id'));
      return (rows ?? []).length > 0;
    },
    async claimSpec(runId, nonceHash) {
      const r = check(
        await admin
          .from('agent_runs')
          .update({ spec_fetched_at: new Date().toISOString() })
          .eq('id', runId)
          .eq('nonce_hash', nonceHash)
          .eq('state', 'running')
          .is('spec_fetched_at', null)
          .select(RUN)
          .maybeSingle(),
      );
      return r ? toRun(r) : null;
    },
    async runningSince(agentId) {
      const r = check(
        await admin.from('agent_runs').select('started_at').eq('agent_id', agentId).eq('state', 'running').not('nonce_hash', 'is', null).maybeSingle(),
      ) as { started_at: string } | null;
      return r?.started_at ?? null;
    },
    async scheduledRunsSince(agentId, since) {
      const { count, error } = await admin
        .from('agent_runs')
        .select('id', { count: 'exact', head: true })
        .eq('agent_id', agentId)
        .eq('origin', 'schedule')
        .not('nonce_hash', 'is', null)
        .gte('started_at', since.toISOString());
      if (error) throw error;
      return count ?? 0;
    },
    async skipFire(x) {
      const at = new Date().toISOString();
      check(
        await admin
          .from('agent_runs')
          .insert({ org_id: x.orgId, agent_id: x.agentId, origin: 'schedule', state: 'skipped', skip_reason: x.reason, started_at: at, finished_at: at }),
      );
    },
    async useConnection(runId, connectionId) {
      check(await admin.from('agent_runs').update({ connection_id: connectionId }).eq('id', runId));
    },
    async routineAsk(routineId) {
      const r = check(
        await admin.from('agent_routines').select('org_id, created_by, title, instruction').eq('id', routineId).maybeSingle(),
      ) as { org_id: string; created_by: string | null; title: string; instruction: string } | null;
      if (!r) return null;
      const m = r.created_by
        ? (check(await admin.from('memberships').select('display_name').eq('org_id', r.org_id).eq('user_id', r.created_by).maybeSingle()) as {
            display_name: string;
          } | null)
        : null;
      return { title: r.title, instruction: r.instruction, from: m?.display_name ?? 'una persona del equipo' };
    },
    async subscriptionLimits(orgId) {
      // A sign-in Anthropic refused is no way to carry on: it is left out, as if it were not there.
      const rows = check(
        await admin.from('connections').select('limits, status_reason').eq('org_id', orgId).eq('provider', 'claude').eq('for_agents', true),
      ) as { limits: unknown; status_reason: string | null }[] | null;
      return (rows ?? []).filter((r) => r.status_reason !== 'refused').map((r) => limitsFromRow(r.limits));
    },
    async pauseRun(runId, from, to) {
      const rows = check(
        await admin
          .from('agent_runs')
          .update({ resume_at: to.resumeAt.toISOString(), resumes: from.resumes + 1, nonce_hash: to.nonceHash, spec_fetched_at: null })
          .eq('id', runId)
          .eq('state', 'running')
          .eq('nonce_hash', from.nonceHash)
          .eq('resumes', from.resumes)
          .is('resume_at', null)
          .select('id'),
      );
      return (rows ?? []).length > 0;
    },
    async pausedRuns() {
      const rows = check(await admin.from('agent_runs').select(RUN).eq('state', 'running').not('resume_at', 'is', null).order('resume_at').limit(100));
      return (rows ?? []).map(toRun);
    },
    async waitUntil(runId, resumeAt) {
      check(await admin.from('agent_runs').update({ resume_at: resumeAt.toISOString() }).eq('id', runId).eq('state', 'running'));
    },
    async claimResume(runId, from, to) {
      const rows = check(
        await admin
          .from('agent_runs')
          .update({ resume_at: null, nonce_hash: to.nonceHash, spec_fetched_at: null, deadline_at: to.deadlineAt })
          .eq('id', runId)
          .eq('state', 'running')
          .eq('nonce_hash', from.nonceHash)
          .not('resume_at', 'is', null)
          .select('id'),
      );
      return (rows ?? []).length > 0;
    },
    async setResumePath(runId, path) {
      check(await admin.from('agent_runs').update({ resume_path: path }).eq('id', runId));
    },
    async setTranscript(runId, path) {
      check(await admin.from('agent_runs').update({ transcript_path: path }).eq('id', runId));
    },
    async teamRepos(orgId, exceptAgentId) {
      const rows = check(await admin.from('agents').select('repos').eq('org_id', orgId).neq('id', exceptAgentId)) as { repos: AgentRepo[] | null }[] | null;
      return (rows ?? []).flatMap((r) => r.repos ?? []);
    },
    async agentBySlug(orgId, slug) {
      const r = check(await admin.from('agents').select('id, slug').eq('org_id', orgId).eq('slug', slug).maybeSingle()) as { id: string; slug: string } | null;
      return r ? { id: r.id, slug: r.slug } : null;
    },
    async pastRuns(orgId, agentId, limit) {
      const rows = (check(
        await admin
          .from('agent_runs')
          .select('id, origin, state, started_at, finished_at, summary, transcript_path')
          .eq('org_id', orgId)
          .eq('agent_id', agentId)
          .order('started_at', { ascending: false })
          .limit(limit),
      ) ?? []) as {
        id: string;
        origin: RunRecord['origin'];
        state: RunRecord['state'];
        started_at: string;
        finished_at: string | null;
        summary: string | null;
        transcript_path: string | null;
      }[];
      return rows.map((r) => ({
        id: r.id,
        origin: r.origin,
        state: r.state,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
        summary: r.summary,
        transcript: !!r.transcript_path,
      }));
    },
  };
}

/** Starts one execution of a Cloud Run job with environment overrides (the same call the Telegram webhook makes). */
export function cloudRunLauncher(auth: GoogleAuth): LaunchJob {
  return async (job, env, opts) => {
    const client = await auth.getClient();
    const res = await client.request({
      url: `https://run.googleapis.com/v2/projects/${job.project}/locations/${job.region}/jobs/${job.name}:run`,
      method: 'POST',
      data: {
        overrides: {
          containerOverrides: [{ env: Object.entries(env).map(([name, value]) => ({ name, value })) }],
          // The execution's own task timeout, in place of the job's (RunJobRequest.Overrides.timeout).
          ...(opts?.timeoutSeconds ? { timeout: `${opts.timeoutSeconds}s` } : {}),
        },
      },
      validateStatus: () => true,
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`Cloud Run ${res.status} starting ${job.name}`);
  };
}

/** Extra runs from spare weekly use (spareCredit.ts), with the service role. */
export function supabaseSpareStore(admin: SupabaseClient): SpareStore {
  return {
    async fillingAgents() {
      const rows = check(await admin.from('agents').select(`${RUNNER_AGENT}, ${workingOrg('agents')}`).is(...AGENTS_MAY_WORK).or(ON_RUNNER).eq('fills_spare', true).returns<RunnerAgentRow[]>());
      return (rows ?? []).map(toRunnerAgent);
    },
    async fillRunsSince(agentId, since) {
      const { count, error } = await admin
        .from('agent_runs')
        .select('id', { count: 'exact', head: true })
        .eq('agent_id', agentId)
        .eq('origin', 'fill')
        .not('nonce_hash', 'is', null)
        .gte('started_at', since.toISOString());
      if (error) throw error;
      return count ?? 0;
    },
    async lastOwnRun(agentId, since) {
      const r = check(
        await admin
          .from('agent_runs')
          .select('state, noteworthy, pushed_work')
          .eq('agent_id', agentId)
          .in('origin', ['schedule', 'fill'])
          .in('state', ['done', 'failed'])
          .gte('started_at', since.toISOString())
          .order('finished_at', { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle(),
      ) as { state: 'done' | 'failed'; noteworthy: boolean; pushed_work: boolean } | null;
      return r ? { state: r.state, noteworthy: r.noteworthy, pushedWork: r.pushed_work } : null;
    },
    async fillsChanged(agentId, since, limit) {
      const rows = check(
        await admin
          .from('agent_runs')
          .select('state, noteworthy, decisions_opened, pushed_code')
          .eq('agent_id', agentId)
          .eq('origin', 'fill')
          .in('state', ['done', 'failed'])
          .gte('started_at', since.toISOString())
          .order('finished_at', { ascending: false, nullsFirst: false })
          .limit(limit),
      ) as { state: string; noteworthy: boolean; decisions_opened: number; pushed_code: boolean }[] | null;
      // The same rule as ai_run_outcomes (20261217900000_credit_history.sql): a failed run is told to people too.
      return (rows ?? []).map((r) => r.state === 'done' && (r.noteworthy || r.decisions_opened > 0 || r.pushed_code));
    },
    async connectionLimits(connectionId) {
      const r = check(await admin.from('connections').select('limits').eq('id', connectionId).maybeSingle()) as { limits: unknown } | null;
      return r ? limitsFromRow(r.limits) : null;
    },
  };
}
