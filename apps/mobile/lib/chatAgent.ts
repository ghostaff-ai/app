import { createContext, useContext } from 'react';

// Which agent's own chat a message is drawn in, if any: an agent's ghost
// beside its message opens its chat, and from its own chat its sheet
// (agent-sheet.md).
// Null in General, in a card's quote, and anywhere else.

export const ChatAgentContext = createContext<string | null>(null);

export function useChatAgent(): string | null {
  return useContext(ChatAgentContext);
}
