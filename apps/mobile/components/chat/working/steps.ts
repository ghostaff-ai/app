import { type ChatMessage, messageText } from '@ghostaff/shared';

// How an agent's reply reads its steps (agent-working-look.md, decision 2).
// The engine (apps/engine/src/chat.ts) starts a reply with
// [first step, 'Escribiendo'], slips each tool's line in before 'Escribiendo',
// and once done adds how long it took ('9 s'). So while it works, 'Escribiendo'
// last is a placeholder until a word is there: the step it is on is the one before.

const WRITING = 'Escribiendo';
const TOOK = /^\d+ s$/;

export type ReadSteps = {
  /** What it is doing now; null once it has finished. */
  now: string | null;
  /** What it has done, in order. */
  done: string[];
  /** How long it took, once finished ('9 s'). */
  took: string | null;
};

export function readSteps(steps: string[], state: ChatMessage['state'], hasText: boolean): ReadSteps {
  const last = steps[steps.length - 1];
  const took = last && TOOK.test(last) ? last : null;
  let list = took ? steps.slice(0, -1) : steps;
  if (state !== 'working') {
    // A job's reply ends on «Hecho», which the finished line already says.
    if (list[list.length - 1] === 'Hecho') list = list.slice(0, -1);
    return { now: null, done: list, took };
  }
  if (list[list.length - 1] === WRITING && !hasText) list = list.slice(0, -1);
  if (list.length === 0) return { now: 'Pensando', done: [], took: null };
  return { now: list[list.length - 1]!, done: list.slice(0, -1), took: null };
}

/** The step as the header says it, under the agent's name: «buscando en el correo…». */
export function workingHeadline(now: string): string {
  return `${now.charAt(0).toLowerCase()}${now.slice(1)}…`;
}

/**
 * What the agent is doing now, as its chat's header says it under its name
 * (agent-working-look.md, decision 4): from its latest reply at work, or null
 * when none is. A reply waiting for an AI account to come back isn't at work.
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
    if (m.authorKind === 'agent' && m.state === 'working' && !m.retryAt && whose(m)) return m;
  }
  return null;
}

function headlineOf(m: ChatMessage): string | null {
  const { now } = readSteps(m.steps, m.state, !!messageText(m.parts).trim());
  return now ? workingHeadline(now) : null;
}
