// The team chat's database and model access for the engine: Supabase with the
// service role, and Claude through the organisation's own AI account (Vertex AI
// in its own Google Cloud project, EU region; its Claude subscription through
// Claude Code; or its API key from the vault).

import Anthropic from '@anthropic-ai/sdk';
import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import OpenAI from 'openai';
import { anthropicMaker, isOpenAiModel, openaiMaker } from '@ghostaff/harness';
import { type AiPick, type ApiCredit, aiPickFrom, atLimit, creditPace, creditPeriod, type ChatMessage, estimateCostUsd, limitsFromRow, limitsToRow, mergeLimits, type TokenUsage, type StepItem, weeklyUseScore } from '@ghostaff/shared';
import { MESSAGE_COLUMNS, messageFromRow } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CloudAccountNotReady } from './cloudAccounts';
import { type AiAccount, AiFailure, type ChatAgent, type ChatStore, type ChatThreadHead, type Level, type Writer } from './chat';
import type { FoundMessage } from './context';
import { type PrintRunner, runClaudePrint } from './claudeCode';
import { subscriptionWriter } from './claudeWriter';
import { CHAT_OPTIONS, harnessWriter, OPENAI_CHAT_MODEL } from './harness/loop';
import { readAiSecret, type Vault } from './vault';
import { log } from './log';
import { avisosFromRows } from './ping';

function check<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data;
}

const text = (t: string) => [{ type: 'text', text: t }];

/** An agent as a reply needs it; `description` is its own job, which its prompt says instead of its ghost's (agentJob). */
const CHAT_AGENT_COLUMNS = 'id, org_id, name, slug, ghost, is_main, department, runner, accounts, description, task, model, agent_avisos(key, label, created_at)';

interface ChatAgentRow {
  id: string;
  org_id: string;
  name: string;
  slug: string | null;
  ghost: ChatAgent['ghost'];
  is_main: boolean;
  department: string;
  runner: ChatAgent['runner'];
  accounts: string[] | null;
  description: string | null;
  task: string | null;
  model: string | null;
  agent_avisos: Array<{ key: string; label: string; created_at: string }> | null;
}

const chatAgentFromRow = (r: ChatAgentRow): ChatAgent => ({
  id: r.id,
  orgId: r.org_id,
  name: r.name,
  slug: r.slug,
  ghost: r.ghost,
  isMain: r.is_main,
  department: r.department,
  runner: r.runner,
  accounts: r.accounts,
  description: r.description,
  task: r.task,
  model: r.model,
  avisos: avisosFromRows(r.agent_avisos),
});

/** The most messages after a summary the engine reads at once: far past what a turn carries (context.ts). */
const CONVERSATION_ROWS = 1000;

/**
 * `afterAgentWrite` runs after each write that finishes an agent's message (the
 * push outbox's trigger has just queued its notifications): the engine drains them.
 */
export function supabaseChatStore(admin: SupabaseClient, opts: { afterAgentWrite?: () => void } = {}): ChatStore {
  return {
    async levelFor(agentId, userId) {
      return check(await admin.rpc('agent_level_for', { target_agent: agentId, member: userId })) as Level;
    },
    async threadLevelFor(threadId, userId) {
      return check(await admin.rpc('thread_level_for', { target_thread: threadId, member: userId })) as Level;
    },
    async thread(id) {
      const r = check(await admin.from('threads').select('id, org_id, agent_id, title, kind').eq('id', id).maybeSingle());
      if (!r) return null;
      // A draft's conversation (agentDrafts.ts): the draft the main agent writes there, and the agent it became.
      const draft = r.kind === 'draft' ? check(await admin.from('agent_drafts').select('id, status, agent_id').eq('thread_id', r.id).maybeSingle()) : null;
      return {
        id: r.id,
        orgId: r.org_id,
        agentId: r.agent_id,
        title: r.title,
        ...(draft ? { draftId: draft.id as string, draftOpen: draft.status === 'open', adjusts: (draft.agent_id as string | null) ?? null } : {}),
      };
    },
    async agent(id) {
      const r = check(await admin.from('agents').select(CHAT_AGENT_COLUMNS).eq('id', id).maybeSingle());
      return r ? chatAgentFromRow(r) : null;
    },
    async orgAgents(orgId) {
      const rows = check(await admin.from('agents').select(CHAT_AGENT_COLUMNS).eq('org_id', orgId)) ?? [];
      return rows.map(chatAgentFromRow);
    },
    async org(orgId) {
      const r = check(await admin.from('organizations').select('name, kind, preview_connectors, runs_between_answers').eq('id', orgId).single());
      const previews: unknown = r?.preview_connectors;
      return {
        name: (r?.name as string | undefined) ?? '',
        kind: r?.kind === 'personal' ? 'personal' : 'company',
        previewConnectors: Array.isArray(previews) ? previews.filter((p): p is string => typeof p === 'string') : [],
        runsBetweenAnswers: r?.runs_between_answers === true,
      };
    },
    async memberNames(orgId) {
      return (check(await admin.from('memberships').select('display_name').eq('org_id', orgId)) ?? []).map((m) => m.display_name as string);
    },
    async recentMessages(threadId, limit): Promise<ChatMessage[]> {
      const rows = check(
        await admin
          .from('messages')
          .select(MESSAGE_COLUMNS)
          .eq('thread_id', threadId)
          .is('import_key', null)
          .order('created_at', { ascending: false })
          .limit(limit),
      );
      return (rows ?? []).map(messageFromRow).reverse();
    },
    async conversation(threadId, agentId) {
      const row = check(
        await admin
          .from('conversation_summaries')
          .select('summary, through_at, through_message')
          .eq('thread_id', threadId)
          .eq('agent_id', agentId)
          .maybeSingle(),
      );
      // An imported chat (chat-import.md) is searched, never carried or summarised: thousands of messages.
      let q = admin.from('messages').select(MESSAGE_COLUMNS).eq('thread_id', threadId).is('import_key', null);
      if (row) q = q.gt('created_at', row.through_at);
      const rows = check(await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(CONVERSATION_ROWS));
      return {
        summary: row ? { text: row.summary as string, throughAt: row.through_at as string, throughMessage: row.through_message as string } : null,
        messages: (rows ?? []).map(messageFromRow).reverse(),
      };
    },
    async saveSummary(s) {
      return check(
        await admin.rpc('save_conversation_summary', {
          target_thread: s.threadId,
          target_agent: s.agentId,
          body: s.text,
          covers_until: s.throughAt,
          last_message: s.throughMessage,
        }),
      ) as boolean;
    },
    async searchMessages(threadId, q): Promise<FoundMessage[]> {
      const rows =
        check(
          await admin.rpc('search_thread_messages', { target_thread: threadId, words: q.words, since: q.since, until: q.until, max_rows: q.max }),
        ) ?? [];
      return (rows as Array<{ id: string; author_kind: 'person' | 'agent'; author_name: string; author_agent: string | null; created_at: string; body: string }>).map((r) => ({
        id: r.id,
        authorKind: r.author_kind,
        authorName: r.author_name,
        authorAgentId: r.author_agent,
        createdAt: r.created_at,
        text: r.body,
      }));
    },
    async startReply(thread: ChatThreadHead, agent: ChatAgent, steps, opts) {
      const { data, error } = await admin
        .from('messages')
        .insert({
          thread_id: thread.id,
          org_id: thread.orgId,
          author_kind: 'agent',
          author_agent: agent.id,
          author_name: agent.name,
          parts: [],
          state: 'working',
          ...stepColumns(steps),
          routine_id: opts?.routineId ?? null,
          reply_to: opts?.replyTo ?? null,
        })
        .select('id')
        .single();
      // 23505: a reply is already being written in this thread.
      if (error && (error as { code?: string }).code === '23505') return null;
      if (error) throw error;
      return data.id as string;
    },
    async passToAgent(askedId, agentId, parts) {
      return check(await admin.rpc('pass_to_agent', { asked: askedId, target_agent: agentId, passed: parts })) as string | null;
    },
    async updateReply(id, patch) {
      const row: Record<string, unknown> = {};
      if (patch.text !== undefined) row.parts = [...text(patch.text), ...(patch.cards ?? [])];
      if (patch.steps) Object.assign(row, stepColumns(patch.steps));
      if (patch.state) {
        row.state = patch.state;
        if (patch.state !== 'working') {
          row.finished_at = new Date().toISOString();
          row.retry_at = null; // a paused reply is only ever «working» (messages_paused_working)
        }
      }
      // A reply someone stopped (stop_reply) keeps what it showed then: nothing the engine still had in hand overwrites it.
      check(await admin.from('messages').update(row).eq('id', id).is('stopped_at', null));
      if (patch.state && patch.state !== 'working') opts.afterAgentWrite?.();
    },
    async replyStopped(id) {
      const row = check(await admin.from('messages').select('stopped_at').eq('id', id).maybeSingle()) as { stopped_at: string | null } | null;
      return !row || row.stopped_at !== null;
    },
    async proposeAction(a) {
      const r = check(
        await admin
          .from('agent_actions')
          .insert({
            org_id: a.orgId,
            thread_id: a.threadId,
            message_id: a.messageId,
            agent_id: a.agentId,
            tool: a.tool,
            input: a.input,
            label: a.label,
            whole_text: a.full ?? null,
            requested_by: a.requestedBy,
            decider: a.decider,
          })
          .select('id')
          .single(),
      );
      if (!r) throw new Error('action not recorded');
      return r.id as string;
    },
    async deleteMessage(id) {
      check(await admin.from('messages').delete().eq('id', id));
    },
    async pauseReply(id, retryAt) {
      check(await admin.from('messages').update({ retry_at: retryAt.toISOString() }).eq('id', id).eq('state', 'working'));
    },
    async dropPausedReply(id) {
      const rows = check(await admin.from('messages').delete().eq('id', id).eq('state', 'working').is('stopped_at', null).select('id')) as { id: string }[] | null;
      return (rows ?? []).length > 0;
    },
    async pausedReplies(now) {
      const rows = check(
        await admin
          .from('messages')
          .select('id, thread_id')
          .eq('state', 'working')
          .lte('retry_at', now.toISOString())
          .order('retry_at')
          .limit(50),
      ) as { id: string; thread_id: string }[] | null;
      return (rows ?? []).map((r) => ({ id: r.id, threadId: r.thread_id }));
    },
    async touchThread(threadId) {
      check(await admin.from('threads').update({ last_message_at: new Date().toISOString() }).eq('id', threadId));
    },
    async agentChat(agentId) {
      return check(await admin.rpc('agent_chat', { target_agent: agentId })) as string;
    },
    async aiAccounts(orgId, model): Promise<AiAccount[]> {
      const accounts = admin
        .from('connections')
        .select('id, provider, settings, limits, status_reason, checked_at, credit_usd, credit_renews_at')
        .eq('org_id', orgId)
        .eq('kind', 'ai');
      const [rows, org] = await Promise.all([
        (isOpenAiModel(model) ? accounts.eq('provider', 'openai') : accounts.eq('for_agents', true))
          .order('position')
          .order('created_at')
          .then(check),
        admin.from('organizations').select('ai_pick').eq('id', orgId).maybeSingle().then(check),
      ]);
      const now = new Date();
      const withCredit = await Promise.all(
        ((rows ?? []) as AccountRow[]).map(async (r) => {
          if (r.credit_usd == null || !r.credit_renews_at) return r;
          const { start } = creditPeriod(r.credit_renews_at, now);
          const spent = check(await admin.rpc('ai_credit_spent', { target: r.id, since: start.toISOString() })) as number | string | null;
          return { ...r, credit: { usd: Number(r.credit_usd), renewsAt: r.credit_renews_at, usedUsd: Number(spent ?? 0) } };
        }),
      );
      return orderAccounts(withCredit, now, aiPickFrom((org as { ai_pick?: unknown } | null)?.ai_pick));
    },
    async recordAiUse(use) {
      check(
        await admin.from('ai_usage').insert({
          org_id: use.orgId,
          connection_id: use.connectionId,
          agent_id: use.agentId,
          message_id: use.messageId ?? null,
          run_id: use.runId ?? null,
          effort: use.effort ?? null,
          source: use.source,
          outcome: use.outcome,
          model: use.model?.slice(0, 80) ?? null,
          input_tokens: use.tokens.input,
          output_tokens: use.tokens.output,
          cache_read_tokens: use.tokens.cacheRead,
          cache_write_tokens: use.tokens.cacheWrite,
          cost_usd: use.costUsd,
        }),
      );
      if (use.aside) return;
      const now = new Date().toISOString();
      const patch: Record<string, unknown> =
        use.outcome === 'ok'
          ? { status: 'ok', status_reason: null, last_used_at: now, checked_at: now }
          : { status: 'failing', status_reason: use.outcome, checked_at: now };
      if (use.limits) {
        const current = check(await admin.from('connections').select('limits').eq('id', use.connectionId).maybeSingle());
        const merged = mergeLimits(limitsFromRow(current?.limits), use.limits);
        if (merged) patch.limits = limitsToRow(merged);
      }
      check(await admin.from('connections').update(patch).eq('id', use.connectionId).eq('org_id', use.orgId));
    },
  };
}

/** How long an account Anthropic refused waits before it is tried in its place again (multiple-ai-accounts.md, decision 2). */
export const REFUSED_RETRY_MS = 60 * 60_000;

/** Whether Anthropic refused an account (a revoked token, access turned off) less than REFUSED_RETRY_MS ago. */
export function refusedLately(row: { status_reason?: string | null; checked_at?: string | null }, now: Date): boolean {
  if (row.status_reason !== 'refused' || !row.checked_at) return false;
  return now.getTime() - Date.parse(row.checked_at) < REFUSED_RETRY_MS;
}

/**
 * The rows of `connections` as accounts to try, in order: the owner's, except
 * that one at a limit that has not reset yet goes last, marked `limited`, and after it one
 * Anthropic refused lately, marked `refused` (still tried by the chat if nothing
 * else answers; skipped by a run, runner.ts).
 *
 * With `most_left` (multiple-ai-accounts.md, decision 2 as amended on 2026-11-30),
 * within each of those groups the Claude subscriptions come first, the one with
 * the most weekly use to lose at its reset first (weeklyUseScore), and then the
 * keys and Google Cloud, which cost per use, in the owner's order. One the owner lists above every
 * subscription goes before them: a credit that would expire unused. So does a key with a monthly credit
 * (`credit`) while it is behind its month's pace (creditPace: less spent than the share of the month gone by),
 * the furthest behind first; on pace or spent, it waits after the subscriptions. Ties keep the owner's order.
 */
/** A row of `connections` as the engine orders accounts from it; `credit` with what it spent this month added. */
interface AccountRow {
  id: string;
  provider: string;
  settings: { project?: string; region?: string } | null;
  limits?: unknown;
  status_reason?: string | null;
  checked_at?: string | null;
  credit_usd?: number | string | null;
  credit_renews_at?: string | null;
  credit?: ApiCredit;
}

/** The score of a key whose monthly credit is behind its month's pace: before every subscription, the furthest behind first. */
const CREDIT_BEHIND = 1e9;

export function orderAccounts(
  rows: AccountRow[],
  now: Date = new Date(),
  pick: AiPick = 'order',
): AiAccount[] {
  const usable: { account: AiAccount; rank: number; score: number }[] = [];
  let aboveSubscriptions = true;
  for (const r of rows) {
    if (r.provider === 'claude') aboveSubscriptions = false;
    const refused = refusedLately(r, now);
    const limits = limitsFromRow(r.limits);
    const rank = refused ? 2 : atLimit(limits, now) ? 1 : 0;
    // Only subscriptions have a weekly limit to spend; the others go after them (-1), or before if listed so.
    const score = pick === 'order' ? 0 : r.provider === 'claude' ? weeklyUseScore(limits, now) : aboveSubscriptions ? Number.MAX_VALUE : creditScore(r, now);
    const marked = refused ? { refused: true as const } : rank === 1 ? { limited: true as const } : {};
    if (r.provider === 'vertex' && r.settings?.project && r.settings.region) {
      usable.push({ account: { id: r.id, provider: 'vertex', project: r.settings.project, region: r.settings.region, ...marked }, rank, score });
    } else if (r.provider === 'anthropic') {
      usable.push({ account: { id: r.id, provider: 'anthropic', ...(r.credit ? { credit: r.credit } : {}), ...marked }, rank, score });
    } else if (r.provider === 'claude' || r.provider === 'openai') {
      usable.push({ account: { id: r.id, provider: r.provider, ...marked }, rank, score });
    }
  }
  // A stable sort: the owner's order within each rank and score.
  return usable.sort((a, b) => a.rank - b.rank || b.score - a.score).map((u) => u.account);
}

/** A key's place under `most_left` when the owner did not list it above the subscriptions: see orderAccounts. */
function creditScore(r: AccountRow, now: Date): number {
  if (r.provider !== 'anthropic' || !r.credit) return -1;
  const { used, budget } = creditPace(r.credit, now);
  return used < 1 && budget > used ? CREDIT_BEHIND + (budget - used) : -1;
}

/** What tokens cost on an account: list price for a key or Google Cloud; nothing per token on a subscription. */
export function costOf(account: AiAccount, model: string, tokens: TokenUsage): number | null {
  return account.provider === 'claude' ? null : estimateCostUsd(model, tokens);
}

/** The model agents talk with; ENGINE_CHAT_MODEL overrides it. */
export const CHAT_MODEL = process.env.ENGINE_CHAT_MODEL || 'claude-opus-5-5';

/**
 * `cloudToken` is a token as the organisation's own Google Cloud account
 * (cloudAccounts.ts): Claude on Vertex AI is called as the organisation, so it
 * only reaches a project that organisation was let into.
 */
export function writerFactory(vault: Vault, cloudToken: (orgId: string) => Promise<string | null>, runClaude: PrintRunner = runClaudePrint) {
  return async (orgId: string, account: AiAccount, opts: { busyFails: boolean; model?: string }): Promise<Writer> => {
    const model = opts.model ?? CHAT_MODEL;
    if (account.provider === 'vertex') {
      let accessToken: string | null;
      try {
        accessToken = await cloudToken(orgId);
      } catch (e) {
        if (e instanceof CloudAccountNotReady) throw new AiFailure('refused', 'the organisation’s Google Cloud account cannot be used');
        throw e;
      }
      if (!accessToken) throw new AiFailure('refused', 'the organisation has no Google Cloud account');
      return harnessWriter(anthropicMaker(new AnthropicVertex({ projectId: account.project, region: account.region, accessToken }), model, CHAT_OPTIONS));
    }
    const secret = await readAiSecret(vault, orgId, account);
    if (!secret) throw new AiFailure('refused', `the ${account.provider} account has nothing in the vault`);
    if (account.provider === 'claude') return subscriptionWriter(secret, runClaude, model, { busyFails: opts.busyFails });
    // An agent whose own model is a Claude one talks with the default on OpenAI.
    if (account.provider === 'openai') return harnessWriter(openaiMaker(new OpenAI({ apiKey: secret }), isOpenAiModel(model) ? model : OPENAI_CHAT_MODEL, CHAT_OPTIONS));
    return harnessWriter(anthropicMaker(new Anthropic({ apiKey: secret }), model, CHAT_OPTIONS));
  };
}

/** A reply's steps as stored: with their kind and detail, and their words alone for app builds from before (steps.ts). */
function stepColumns(steps: StepItem[]): { steps: string[]; step_items: StepItem[] } {
  return { steps: steps.map((s) => s.text), step_items: steps };
}
