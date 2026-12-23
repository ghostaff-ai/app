// The interview's turns that nobody asked for (docs/plans/ongoing/direccion-goes-after-you.md).
//
// - Offering it to a space that already existed: the first time someone opens Dirección's chat
//   after this shipped, the app asks (POST /agents/:id/interview) and Dirección offers it once, with
//   «Vale, empezamos» and «Ahora no» under it. An offer nobody answers in a day counts as a no.
// - The morning nudge: while it goes on and nobody has written in Dirección's chat for most of a day
//   (its routines' answers don't count), the tick has it ask the next question, between 10:00 and
//   13:00 Madrid time, once a day, at most three days in a row, as whoever started the interview if
//   they can still talk to it. Someone writing sets the count back to none (chat.ts).
//
// A new space needs neither: Dirección's first words there are the interview's (chat.ts, answerWaiting).

import { INTERVIEW_TOPICS, interviewProgress } from '@ghostaff/shared';
import { isMainAgent, tellsNothing } from '@ghostaff/shared/services';
import { beforeWriting, type ChatDeps, type ChatThreadHead, RESUMING, speakUnasked } from './chat';
import { Refusal } from './connections';
import { INTERVIEW_TOOL, type Interview, type InterviewStore, MAX_NUDGES, QUICK_TOOL } from './interview';
import { log, nameOnly } from './log';
import { NOTHING_NEW } from './runner';
import { step } from './tools';

/** The step of its turn offering the interview. */
const GREETING = step('Saludando');
/** Nobody answered Dirección's last word for this long before a nudge. */
const QUIET_MS = 20 * 3_600_000;
/** An offer nobody answers in this long is a no. */
const OFFER_MS = 24 * 3_600_000;
const ZONE = 'Europe/Madrid';
/** The nudge goes between these hours, Madrid time. */
const NUDGE_FROM = 10;
const NUDGE_TO = 13;

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

function inWindow(at: Date): boolean {
  const { hour } = madrid(at);
  return hour >= NUDGE_FROM && hour < NUDGE_TO;
}

function madrid(at: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

/**
 * Offers the interview, once, in a space that has never had one: Dirección says it in its chat.
 * `{ offered: false }` when the space had one already, or Dirección is answering right now.
 * When Dirección was busy, had no AI account working or its reply could not start, the offer is taken back,
 * so it is made the next time the chat is opened.
 */
export async function offerInterview(deps: ChatDeps, userId: string, agentId: unknown): Promise<{ offered: boolean }> {
  if (!isUuid(agentId)) throw new Refusal(400, 'bad_request', 'agent must be a uuid');
  if (!deps.interviews) throw new Refusal(404, 'not_found', 'no interviews here');
  const agent = await deps.chat.agent(agentId);
  if (!agent) throw new Refusal(404, 'not_found', 'agent not found');
  if (!isMainAgent(agent)) throw new Refusal(400, 'bad_request', 'only the main agent interviews');
  if ((await deps.chat.levelFor(agent.id, userId)) !== 'talk') throw new Refusal(403, 'not_allowed', 'you may not talk to this agent');

  const interviews = deps.interviews;
  if (!(await interviews.begin(agent.orgId, 'offered', userId))) return { offered: false };
  const withdraw = () =>
    interviews.withdrawOffer(agent.orgId, userId).catch((err) => log.error('engine.interview.offer.remove.failed', { orgId: agent.orgId, error: nameOnly(err) }));
  let thread: ChatThreadHead;
  let replyId: string | null;
  try {
    thread = { id: await deps.chat.agentChat(agent.id), orgId: agent.orgId, agentId: agent.id, title: agent.name };
    replyId = await deps.chat.startReply(thread, agent, [GREETING]);
  } catch (e) {
    // Nothing was said: take the offer back, or it is never made again (and in a day counts as a no).
    await withdraw();
    throw e;
  }
  if (!replyId) {
    // Busy: it is offered the next time the chat is opened.
    await interviews.withdrawOffer(agent.orgId, userId);
    return { offered: false };
  }
  // Failing before Dirección's reply is written ends it failed and takes the offer back, as above.
  const { kind } = await beforeWriting(deps, replyId, () => deps.chat.org(agent.orgId), withdraw);
  const whom = kind === 'personal' ? 'conocer mejor a la persona' : 'conocer mejor la empresa';
  const line =
    `[Ghostaff: acaban de abrir tu chat. Ofrece en dos frases, sin agobiar, ${INTERVIEW_TOPICS[kind].length} preguntas cortas para ${whom} y así hacer más cosas sin que te las pidan; ` +
    `se contestan con un audio, escribiendo o tocando una respuesta. Pon «Vale, empezamos» y «Ahora no» con ${QUICK_TOOL}. No hagas todavía ninguna pregunta de la entrevista.]`;
  const said = await speakUnasked(deps, thread, agent, replyId, line, userId, GREETING, withdraw);
  if (!said.ok) {
    // It could not say it (no AI account working): offered again the next time the chat is opened.
    await interviews.withdrawOffer(agent.orgId, userId);
    return { offered: false };
  }
  return { offered: true };
}

/** On the tick: offers nobody answered become a no, and interviews nobody answers get their morning question. */
export async function nudgeInterviews(deps: ChatDeps, store: InterviewStore, now: Date = new Date()): Promise<number> {
  let nudged = 0;
  const morning = inWindow(now);
  for (const iv of await store.live()) {
    // Outside the morning only offers can change: nothing to read for the rest.
    if (!morning && iv.status !== 'offered') continue;
    try {
      if (await nudge(deps, store, iv, now)) nudged += 1;
    } catch (e) {
      log.error('engine.interview.nudge.failed', { orgId: iv.orgId, error: e });
    }
  }
  return nudged;
}

async function nudge(deps: ChatDeps, store: InterviewStore, iv: Interview, now: Date): Promise<boolean> {
  if (iv.status === 'offered') {
    if (now.getTime() - new Date(iv.updatedAt).getTime() > OFFER_MS) await store.update(iv.orgId, { status: 'declined' });
    return false;
  }
  if (iv.status !== 'open' || iv.nudges >= MAX_NUDGES || !iv.startedBy) return false;
  if (!inWindow(now)) return false;
  if (iv.lastNudgedAt && madrid(new Date(iv.lastNudgedAt)).day === madrid(now).day) return false;

  const { kind } = await deps.chat.org(iv.orgId);
  const { left } = interviewProgress(kind, iv.covered);
  if (!left.length) {
    await store.update(iv.orgId, { status: 'done' });
    return false;
  }
  const agent = (await deps.chat.orgAgents(iv.orgId)).find((a) => isMainAgent(a));
  if (!agent) return false;
  // It speaks as whoever started the interview: only while they may still talk to it.
  if ((await deps.chat.levelFor(agent.id, iv.startedBy)) !== 'talk') return false;
  const threadId = await deps.chat.agentChat(agent.id);
  // The conversation, not its routines' answers (a daily report must not keep the question from coming).
  const last = (await deps.chat.recentMessages(threadId, 30)).filter((m) => !m.routineId && !m.deletedAt).at(-1);
  // Only when Dirección spoke last, and long enough ago: a person's message waiting is the chat's to answer.
  if (!last || last.authorKind !== 'agent' || last.authorAgentId !== agent.id || last.state !== 'done') return false;
  if (now.getTime() - new Date(last.createdAt).getTime() < QUIET_MS) return false;

  const thread: ChatThreadHead = { id: threadId, orgId: iv.orgId, agentId: agent.id, title: agent.name };
  const replyId = await deps.chat.startReply(thread, agent, [RESUMING], {});
  // Busy: the next tick tries again, with the nudge unspent.
  if (!replyId) return false;
  if (!(await store.claimNudge(iv, now))) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  const line =
    `[Ghostaff: nadie ha contestado desde tu última pregunta de la entrevista. Retómala con una sola pregunta, del primer tema que falta (${left[0]!.ask}), ` +
    `en una o dos frases, cercana y sin reproches, con respuestas rápidas (${QUICK_TOOL}) si encajan. Si te dicen que lo dejan, termina con ${INTERVIEW_TOOL}. ` +
    `Si ves que ya no hace falta preguntar nada, contesta exactamente ${NOTHING_NEW}.]`;
  const said = await speakUnasked(deps, thread, agent, replyId, line, iv.startedBy, RESUMING);
  if (said.ok && tellsNothing(said.text)) {
    await deps.chat.deleteMessage(replyId);
    return false;
  }
  return said.ok;
}
