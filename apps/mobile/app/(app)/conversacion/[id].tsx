import { type Href, Redirect, useLocalSearchParams } from 'expo-router';
import { Loading, Notice } from '@/components/ui';
import { useThreadRoute } from '@/lib/hooks/useChat';

// A link to a thread by its id (a push or an OK card from before one chat per
// agent, group-chat-per-agent.md): every thread is now an agent's chat,
// General (general-chat.md) or an agent being created («Nuevo agente»,
// agent-builder.md), so it opens that.

export default function Conversacion() {
  const { id, m } = useLocalSearchParams<{ id: string; m?: string }>();
  const route = useThreadRoute(id ?? null);
  if (route === undefined) return <Loading />;
  if (!route) return <Notice title="No encontramos esta conversación" body="Puede que ya no puedas ver a este agente." />;
  // A card's «Ver en el chat» (card-screen.md, PR 4) opens it at the message it started in.
  return <Redirect href={(m && route.startsWith('/chat/') ? `${route}?m=${encodeURIComponent(m)}` : route) as Href} />;
}
