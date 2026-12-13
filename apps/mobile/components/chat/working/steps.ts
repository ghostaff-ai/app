import { type ChatMessage, messageText, type StepItem, stepsOf } from '@ghostaff/shared';

// How an agent's reply reads its steps (agent-working-look.md, decision 2).
// While it works, the last step is what it does now (apps/engine/src/chat.ts):
// a tool's, or «Escribiendo» once words come. A message from before step_items
// kept «Escribiendo» last from the start, as a placeholder until a word was
// there: read that way, the step it is on is the one before. Once done, the
// last step may be how long it took ('9 s'), and a job's ends on «Hecho».

const THINKING: StepItem = { text: 'Pensando', kind: 'other' };

export type ReadSteps = {
  /** What it is doing now; null once it has finished. */
  now: StepItem | null;
  /** What it has done, in order. */
  done: StepItem[];
  /** How long it took, once finished ('9 s'). */
  took: string | null;
};

export function readSteps(steps: StepItem[], state: ChatMessage['state'], hasText: boolean): ReadSteps {
  const last = steps[steps.length - 1];
  const took = last?.kind === 'took' ? last.text : null;
  // Words may come between tools, each time a writing step: it counts once, the last.
  const lastWriting = steps.findLastIndex((st) => st.kind === 'writing');
  let list = (took ? steps.slice(0, -1) : steps).filter((st, i) => st.kind !== 'writing' || i === lastWriting);
  if (state !== 'working') {
    // A job's reply ends on «Hecho», which the finished line already says.
    if (list[list.length - 1]?.kind === 'done') list = list.slice(0, -1);
    return { now: null, done: list, took };
  }
  if (list[list.length - 1]?.kind === 'writing' && !hasText) list = list.slice(0, -1);
  if (list.length === 0) return { now: THINKING, done: [], took: null };
  return { now: list[list.length - 1]!, done: list.slice(0, -1), took: null };
}

/**
 * A reply still «working» with nothing being done meanwhile: one waiting for
 * an AI account to come back (retry_at), or a job paused at its limit (its
 * step says so). The app draws it resting.
 */
export function isPausedReply(m: Pick<ChatMessage, 'state' | 'retryAt' | 'steps' | 'stepItems'>): boolean {
  if (m.state !== 'working') return false;
  if (m.retryAt) return true;
  const steps = stepsOf(m);
  return steps[steps.length - 1]?.kind === 'paused';
}

/** The step as the header says it, under the agent's name: «buscando en el correo…». */
export function workingHeadline(now: string): string {
  return `${now.charAt(0).toLowerCase()}${now.slice(1)}…`;
}

/**
 * What the agent is doing now, as its chat's header says it under its name
 * (agent-working-look.md, decision 4): from its latest reply at work, or null
 * when none is. A paused reply (isPausedReply) isn't at work.
 */
export function agentAtWork(messages: ChatMessage[], agentId: string): string | null {
  const m = latestAtWork(messages, (m) => m.authorAgentId === agentId);
  return m ? headlineOf(m) : null;
}

/** The same for a chat with the whole team (General): «Dirección: buscando en el correo…». */
export function teamAtWork(messages: ChatMessage[]): string | null {
  const m = latestAtWork(messages, () => true);
  const line = m ? headlineOf(m) : null;
  return m && line ? `${m.authorName}: ${line}` : null;
}

function latestAtWork(messages: ChatMessage[], whose: (m: ChatMessage) => boolean): ChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.authorKind === 'agent' && m.state === 'working' && !isPausedReply(m) && whose(m)) return m;
  }
  return null;
}

function headlineOf(m: ChatMessage): string | null {
  const { now } = readSteps(stepsOf(m), m.state, !!messageText(m.parts).trim());
  return now ? workingHeadline(now.text) : null;
}
