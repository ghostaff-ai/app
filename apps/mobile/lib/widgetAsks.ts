import { type ChatMessage, messageText } from '@ghostaff/shared';

// Asking an agent for a widget, or for a change to one, from where the widgets are (agent-photo.md, PR 5).
// It is a message in the agent's chat like any other, so whoever reads the chat sees it and the agent
// answers there; its first words say what it asks, and what is still being made is read back from the
// chat itself: nothing else to store, and a colleague sees it too.

const CREATE = 'Crea un widget: ';
const CHANGE = /^Cambia el widget «([^»]+)»: ([\s\S]+)$/;

/** Longer than any reply or run takes: one nobody ever answered stops showing as being made. */
const GIVE_UP_MS = 60 * 60_000;

export interface WidgetAsk {
  id: string;
  /** The widget to change; null for a new one. */
  title: string | null;
  words: string;
}

/** The message that asks for it. A title's own quotes would end it early, so they go. */
export const widgetAskText = (title: string | null, words: string): string =>
  title === null ? `${CREATE}${words.trim()}` : `Cambia el widget «${title.replace(/[«»]/g, '')}»: ${words.trim()}`;

/** Whether an ask is about this widget. */
export const asksAbout = (ask: WidgetAsk, title: string): boolean => ask.title !== null && ask.title === title.replace(/[«»]/g, '');

function readAsk(m: ChatMessage): WidgetAsk | null {
  if (m.authorKind !== 'person' || m.deletedAt) return null;
  const text = messageText(m.parts);
  if (text.startsWith(CREATE)) return { id: m.id, title: null, words: text.slice(CREATE.length) };
  const change = CHANGE.exec(text);
  return change ? { id: m.id, title: change[1]!, words: change[2]! } : null;
}

/** Whether someone asked for a widget lately: a run's file reaches the app a little after its answer, so it looks again for a while. */
export const askedLately = (messages: ChatMessage[], now: Date): boolean =>
  messages.some((m) => now.getTime() - Date.parse(m.createdAt) < 15 * 60_000 && readAsk(m) !== null);

/** What the agent has been asked for and hasn't finished answering, oldest first. `messages` is its chat, oldest first. */
export function pendingWidgetAsks(messages: ChatMessage[], agentId: string, now: Date): WidgetAsk[] {
  let open: WidgetAsk[] = [];
  for (const m of messages) {
    if (m.authorAgentId === agentId && m.state !== 'working') open = [];
    else if (now.getTime() - Date.parse(m.createdAt) < GIVE_UP_MS) {
      const ask = readAsk(m);
      if (ask) open.push(ask);
    }
  }
  return open;
}
