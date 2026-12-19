import { type Agent, type AgentPhoto, type AgentRun, arrangeWidgets, type ChatMark, type ChatThread, type Decision, type GoalBlock, goalPathAt, markOf } from '@ghostaff/shared';
import { isMainAgent, tellsNothing } from '@ghostaff/shared/services';
import { firstSentence, plainLine } from '@/lib/chat';
import { shortDate, todayIso } from '@/lib/format';
import { GHOST_ORDER } from '@/lib/team';
import { cardOwner } from '@/lib/team/filters';
import { type AgentTag, agentTag, waitingByAgent } from '@/lib/team/status';

// What each agent's card on Equipo says besides its name (empresa-equipo-decision.md, decision 12): the
// one thing it has for the person, its goal, and the order of the cards. Pure, so the tests read it.

/**
 * The photo's first goal in the order people see its widgets (pinned first, widget-look.md), with the title they gave
 * it; null for an agent without one.
 */
export function cardGoal(photo: AgentPhoto | undefined): GoalBlock | null {
  const w = photo && arrangeWidgets(photo.blocks, photo.settings).find((x) => x.block.kind === 'goal');
  if (!w) return null;
  const goal = w.block as GoalBlock;
  return w.name === goal.title ? goal : { ...goal, title: w.name };
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * A goal as a bar, each as a share of the way from its base to its target: `done`, how far its last
 * point got, and `due`, where its path says it should be today. Works for goals that go down too.
 */
export function goalProgress(goal: GoalBlock, now = new Date()): { done: number; due: number } {
  const way = goal.target - goal.base;
  if (way === 0) return { done: 1, due: 1 };
  const last = goal.points[goal.points.length - 1];
  const value = last ? last[1] : goal.base;
  return { done: clamp((value - goal.base) / way), due: clamp((goalPathAt(goal, todayIso(now)) - goal.base) / way) };
}

/** How long ago, said short: «ahora», «hace 5 min», «hace 2 h», «ayer», «hace 3 días», else the date. */
export function agoLabel(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return 'ahora';
  const days = Math.round((Date.parse(todayIso(now)) - Date.parse(todayIso(at))) / 86_400_000);
  if (days <= 0) return minutes < 60 ? `hace ${minutes} min` : `hace ${Math.floor(minutes / 60)} h`;
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} días`;
  return shortDate(todayIso(at));
}

/**
 * An agent's last news, in whole sentences: what its last run says happened (the headline it wrote, else
 * its first sentence), or the last thing said in its chat («Bea: Hoy la cierro yo»), whichever is newer.
 * A run's words are posted in the chat too: that message is the run's news, not newer ones. Null when
 * there is neither.
 */
export function lastNews(agentName: string, run: AgentRun | undefined, chat: ChatThread | null): { text: string; at: string } | null {
  const ran = run?.headline ?? firstSentence(run?.summary ?? '');
  const fromRun = run && ran ? { text: ran, at: run.finishedAt ?? run.startedAt } : null;
  const words = chat?.lastText && !tellsNothing(chat.lastText) ? chat.lastText : '';
  const said = firstSentence(words);
  if (!chat || !said) return fromRun;
  const byPerson = !!chat.lastAuthor && chat.lastAuthor !== agentName;
  const fromChat = { text: byPerson ? `${chat.lastAuthor}: ${said}` : said, at: chat.lastMessageAt };
  if (!fromRun) return fromChat;
  if (!byPerson && plainLine(words).startsWith(plainLine(run?.summary ?? ''))) return fromRun;
  return Date.parse(fromChat.at) > Date.parse(fromRun.at) ? fromChat : fromRun;
}

/** One agent's card on Equipo. */
export interface TeamCard {
  agent: Agent;
  tag: AgentTag;
  /** Something in its chat the person hasn't read, or they marked it «no leído». */
  unread: boolean;
  /** Pinned by the person: on top, in the order pinned (chat-like-whatsapp.md, 2026-12-12). */
  pinned: boolean;
  /** Silenced by the person, still holding. */
  muted: boolean;
  /** Its chat has a thread: only then can opening it clear a «no leído». */
  hasThread: boolean;
  /** Its last run this week failed. */
  failed: boolean;
  /** What it asks, while a decision of its waits: said instead of its news. */
  question: string | null;
  news: { text: string; at: string } | null;
  goal: GoalBlock | null;
}

/**
 * Equipo's cards, the latest thing that happened on top (Álvaro, 2026-12-12): first the chats the person
 * pinned, in the order pinned (`marks`, chat-like-whatsapp.md), then whoever is at work now, then by when
 * each one's last news came, or its open question if that is later, and last those with nothing to tell.
 * Equal ones: the main agent, then by their ghost and name. A helper has no card: its waiting question is its boss's.
 */
export function teamCards(team: {
  agents: readonly Agent[];
  threads: readonly ChatThread[];
  decisions: readonly Decision[];
  working: ReadonlySet<string>;
  photos: ReadonlyMap<string, AgentPhoto>;
  runs: ReadonlyMap<string, AgentRun>;
  /** The person's own pins, unread marks and silences. */
  marks?: readonly ChatMark[];
}): TeamCard[] {
  const marks = team.marks ?? [];
  const waiting = waitingByAgent(team.decisions);
  const cards = team.agents.map((agent) => {
    const chat = team.threads.find((t) => t.agentId === agent.id && t.lastText !== null) ?? null;
    const asked = team.decisions.find((d) => !d.answer && d.agent?.id === agent.id);
    const news = lastNews(agent.name, team.runs.get(agent.id), chat);
    const working = team.working.has(agent.id);
    const mark = markOf(marks, agent.id);
    const card: TeamCard = {
      agent,
      tag: agentTag({ waiting: waiting[agent.id] ?? 0, working }),
      unread: (chat?.unread ?? false) || mark.unread,
      pinned: mark.pinnedAt !== null,
      muted: mark.muted !== null,
      hasThread: team.threads.some((t) => t.agentId === agent.id),
      failed: team.runs.get(agent.id)?.state === 'failed',
      question: asked ? plainLine(asked.question) : null,
      news,
      goal: cardGoal(team.photos.get(agent.id)),
    };
    const at = Math.max(news ? Date.parse(news.at) : 0, asked ? Date.parse(asked.createdOn) || 0 : 0);
    return { card, at: working ? Infinity : at, pinnedAt: mark.pinnedAt, askedAt: asked ? Date.parse(asked.createdOn) || 0 : 0 };
  });
  // A helper is no card of its own (agents-under-agents.md, decision 9): what it waits for is on its boss's card.
  const byId = new Map(team.agents.map((a) => [a.id, a]));
  const top = new Map(cards.map((c) => [c.card.agent.id, c]));
  for (const c of cards) {
    const owner = cardOwner(c.card.agent, byId);
    if (owner.id === c.card.agent.id) continue;
    top.delete(c.card.agent.id);
    const boss = cards.find((x) => x.card.agent.id === owner.id)!;
    const theirs = waiting[c.card.agent.id] ?? 0;
    if (!theirs) continue;
    const mine = boss.card.tag?.kind === 'waiting' ? boss.card.tag.count : 0;
    boss.card.tag = agentTag({ waiting: mine + theirs, working: boss.card.tag?.kind === 'working' });
    if (!boss.card.question && c.card.question) boss.card.question = `${c.card.agent.name} te espera: ${c.card.question}`;
    if (boss.at !== Infinity) boss.at = Math.max(boss.at, c.askedAt);
  }
  return [...top.values()]
    .sort((a, b) => {
      if (a.pinnedAt || b.pinnedAt) {
        if (!a.pinnedAt || !b.pinnedAt) return a.pinnedAt ? -1 : 1;
        if (a.pinnedAt !== b.pinnedAt) return a.pinnedAt.localeCompare(b.pinnedAt);
      }
      if (a.at !== b.at) return b.at - a.at;
      const [x, y] = [a.card.agent, b.card.agent];
      return Number(isMainAgent(y)) - Number(isMainAgent(x)) || GHOST_ORDER.indexOf(x.ghost) - GHOST_ORDER.indexOf(y.ghost) || x.name.localeCompare(y.name);
    })
    .map((c) => c.card);
}
