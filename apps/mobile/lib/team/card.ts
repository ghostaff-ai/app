import { type AgentPhoto, type AgentRun, type ChatThread, type FigureBlock, type GoalBlock, goalPathAt } from '@ghostaff/shared';
import { agentLastLine, firstLine } from '@/lib/chat';
import { shortDate, todayIso } from '@/lib/format';

// What each agent's card on Equipo says besides its name (empresa-equipo-decision.md, decision 4):
// the headline of its photo and the last thing it did or said. Pure, so the tests read it.

/** How many figures a card shows when the photo has no goal. */
export const CARD_FIGURES = 3;

export type CardHeadline = { kind: 'goal'; goal: GoalBlock } | { kind: 'figures'; figures: FigureBlock[] } | null;

/** The photo's first goal, else its first figures, else nothing: an agent without a photo shows no block. */
export function cardHeadline(photo: AgentPhoto | undefined): CardHeadline {
  if (!photo) return null;
  const goal = photo.blocks.find((b): b is GoalBlock => b.kind === 'goal');
  if (goal) return { kind: 'goal', goal };
  const figures = photo.blocks.filter((b): b is FigureBlock => b.kind === 'figure').slice(0, CARD_FIGURES);
  return figures.length ? { kind: 'figures', figures } : null;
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
 * «Lo último» on an agent's card: what its last run says it did, or the last thing said in its chat
 * («Bea: hoy la cierro yo»), whichever is newer. Null when there is neither.
 */
export function lastWord(agentName: string, run: AgentRun | undefined, chat: ChatThread | null): { text: string; at: string } | null {
  const said = agentLastLine(agentName, chat);
  const fromChat = chat && said ? { text: said, at: chat.lastMessageAt } : null;
  const done = run ? firstLine(run.summary ?? '') : '';
  const fromRun = run && done ? { text: done, at: run.finishedAt ?? run.startedAt } : null;
  if (!fromRun) return fromChat;
  if (!fromChat) return fromRun;
  return Date.parse(fromChat.at) > Date.parse(fromRun.at) ? fromChat : fromRun;
}
