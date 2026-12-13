// «Probar» on «Nuevo agente» (docs/plans/ongoing/agent-builder.md, slice 3): the draft runs once, as
// if it had started, and says what it would have done today. It reads with the tools of its accounts
// and nothing else: a tool that writes is not even offered (readOnly), so nothing is done or
// proposed. Its answer is kept in the draft (set_agent_draft_trial, as the owner who pressed
// «Probar») and shown in the card; the draft's conversation keeps a line pointing at it.
//
// It answers in a message of the draft's conversation, so a trial waits for the main agent's reply
// there and two trials of one draft never run at once (startReply refuses a second «working» message).

import type { AgentGhost } from '@ghostaff/shared';
import { answerTrial, type ChatAgent, type ChatDeps, TRYING_OUT } from './chat';
import { Refusal } from './connections';
import { log } from './log';
import {  } from './tools';

interface TrialDraft {
  id: string;
  org_id: string;
  thread_id: string;
  name: string | null;
  ghost: AgentGhost;
  department: string | null;
  description: string | null;
  task: string | null;
  accounts: string[] | null;
  status: string;
}

/** The longest answer kept, as set_agent_draft_trial allows. */
const TRIAL_LIMIT = 20_000;

const TRIAL_FAILED = 'No he podido hacer la prueba ahora. Vuelve a pulsar «Probar» en un momento.';

/** What the conversation says once the answer is in the card. */
export function trialPointer(name: string): string {
  return `He hecho una prueba de ${name}: lo que haría hoy está en su ficha, en «Prueba».`;
}

export async function trialDraft(deps: ChatDeps, userId: string, accessToken: string, draftId: unknown): Promise<{ ran: boolean }> {
  if (typeof draftId !== 'string' || !/^[0-9a-f-]{36}$/i.test(draftId)) throw new Refusal(400, 'bad_request', 'draft must be a uuid');
  if (!deps.asPerson) throw new Refusal(503, 'drafts_off', 'drafts are not configured on this engine');
  const client = deps.asPerson(accessToken);
  // Read as the person: only an owner sees a draft (row-level security).
  const { data: draft, error } = await client
    .from('agent_drafts')
    .select('id, org_id, thread_id, name, ghost, department, description, task, accounts, status')
    .eq('id', draftId)
    .maybeSingle<TrialDraft>();
  if (error) throw error;
  if (!draft) throw new Refusal(404, 'not_found', 'draft not found');
  if (draft.status !== 'open') throw new Refusal(409, 'draft_closed', 'this draft is no longer open');
  if (!draft.name?.trim() || !draft.task?.trim()) throw new Refusal(409, 'draft_incomplete', 'a trial needs a name and instructions');

  const thread = await deps.chat.thread(draft.thread_id);
  const main = thread?.agentId ? await deps.chat.agent(thread.agentId) : null;
  if (!thread || !main) throw new Refusal(404, 'not_found', 'draft conversation not found');
  // The draft as if it had started; it spends and is recorded as the main agent, whose conversation it is.
  const agent: ChatAgent = {
    id: main.id,
    orgId: draft.org_id,
    name: draft.name,
    ghost: draft.ghost,
    department: draft.department ?? 'direccion',
    runner: 'chat',
    isMain: false,
    description: draft.description,
    task: draft.task,
    accounts: draft.accounts,
  };
  const replyId = await deps.chat.startReply(thread, main, [TRYING_OUT]);
  if (!replyId) throw new Refusal(409, 'busy', 'the conversation is answering; try again when it ends');
  let said: { text: string; ok: boolean };
  try {
    said = await answerTrial(deps, thread, agent, replyId, userId);
  } catch (e) {
    // Failing before the reply took over (reading the organisation) must not leave the conversation «working».
    await deps.chat.updateReply(replyId, { text: TRIAL_FAILED, state: 'failed' }).catch(() => {});
    throw e;
  }
  // Without an answer the message already says why (no AI account, a failure).
  if (!said.ok || !said.text) return { ran: false };

  const { error: kept } = await client.rpc('set_agent_draft_trial', { target_draft: draft.id, trial_text: said.text.slice(0, TRIAL_LIMIT) });
  if (kept) {
    // Started or discarded meanwhile: the answer stays in the conversation, where it was written.
    log.warn('engine.agentDraft.trial.unkept', { orgId: draft.org_id, error: kept });
    return { ran: false };
  }
  await deps.chat.updateReply(replyId, { text: trialPointer(draft.name) });
  return { ran: true };
}
