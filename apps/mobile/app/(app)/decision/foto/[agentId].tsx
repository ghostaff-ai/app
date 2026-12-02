import { useLocalSearchParams } from 'expo-router';
import { CardView } from '@/components/card/CardView';

// The block an agent proposes for its photo, on its own screen (card-screen.md, PR 1).
export default function ProposalScreen() {
  const { agentId } = useLocalSearchParams<{ agentId: string }>();
  return <CardView kind="foto" id={agentId} />;
}
