import { Redirect, useLocalSearchParams } from 'expo-router';

// An agent's widgets have no screen of their own: they are the other side of its chat on a phone and beside
// it on a desktop (chat/[agent].tsx). This address, in links and older pushes, opens them there.

export default function Agente() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={`/chat/${id}?ver=widgets`} />;
}
