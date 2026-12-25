// An agent's trays (docs/plans/ongoing/sede-and-trays.md, decision 6): items it leaves for a person
// to answer in a row, each with the same two or three actions («Al embudo» / «Descartar»). The agent
// keeps them in its record (record/trays.ts reads the file); the database's `trays` and `tray_items`
// hold what the app shows; a person's answer is stored at once and written back into the file by the
// sync, as a decision's is. Pure, no I/O.

import type { AgentAppearance } from './appearance';
import type { CardMedia } from './media';

/** One of a tray's buttons, in the order the agent wrote them: the first is the yes. */
export interface TrayAction {
  id: string;
  label: string;
  /** It asks the person for words («Yo hubiera puesto…»): tapping it opens the note box; it isn't sent without one. */
  needsNote?: boolean;
}

/** What an item shows, in the app's words. */
export interface TrayItemContent {
  title: string;
  detail: string | null;
  text: string | null;
  link: string | null;
  tags: string[];
  /** What to watch or look at before answering (media.ts); absent when none. */
  media?: CardMedia[];
}

/** A person's answer to an item, while the agent doesn't have it yet. */
export interface TrayAnswer {
  /** The id of the action chosen. */
  action: string;
  note: string | null;
  byName: string | null;
  at: string;
  /** In the agent's file already: it can no longer be taken back. */
  writtenBack: boolean;
}

export interface TrayItem {
  /** The row's id, what an answer names. */
  id: string;
  /** The item's id in the file, stable across the agent's runs. */
  itemId: string;
  content: TrayItemContent;
  answer: TrayAnswer | null;
}

export interface Tray {
  id: string;
  orgId: string;
  agentId: string;
  /** Its agent; `appearance` as agents.appearance, read by appearanceFrom. */
  agent: { name: string; ghost: string; appearance?: AgentAppearance | null } | null;
  /** The file's name without `.yaml`: `radar` for `agentes/comercial/bandejas/radar.yaml`. */
  name: string;
  title: string;
  explanation: string | null;
  /** Two or three; the first is the yes, the second what a swipe left gives. */
  actions: TrayAction[];
  /** The items that wait for an answer, in the file's order. */
  items: TrayItem[];
  updatedAt: string;
}

/**
 * The plan's limits: 10 trays an agent, 300 items a tray, 600 characters a text, 300 KB a file. Tags
 * and the note are ours: a few short words, and the note as long as a decision's.
 */
export const TRAY_LIMITS = { trays: 10, items: 300, text: 600, fileBytes: 300_000, actions: 3, tags: 10, tag: 40, note: 2000 } as const;
