import { useLocalSearchParams } from 'expo-router';
import { CardView } from '@/components/card/CardView';

// An agent's action waiting for an OK, on its own screen (card-screen.md, PR 1).
export default function ActionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CardView kind="accion" id={id} />;
}
