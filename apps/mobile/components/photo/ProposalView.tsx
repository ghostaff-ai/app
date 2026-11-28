import type { PhotoProposal } from '@ghostaff/shared';
import { Text, View } from 'react-native';
import { Button, ErrorText } from '@/components/ui';
import { PhotoBlockView } from './PhotoView';

// A block an agent proposes for its photo, on its page (agent-photo.md, PR 3):
// drawn as it would be, with why, and «Ahora no» or «Añadir» for whoever may
// talk to it. The same proposal is a card in Decisiones.

export function ProposalView({
  proposal,
  agentName,
  canAnswer,
  busy,
  error,
  onAnswer,
}: {
  proposal: PhotoProposal;
  agentName: string;
  canAnswer: boolean;
  busy: boolean;
  error: string | null;
  onAnswer: (answer: 'add' | 'decline') => void;
}) {
  return (
    <View testID="photo-proposal" className="mt-2">
      <Text className="mb-2 ml-1 text-footnote text-muted">{agentName} propone añadir</Text>
      <View style={{ opacity: 0.72 }}>
        <PhotoBlockView block={proposal.block} />
      </View>
      {proposal.why ? <Text className="mb-3 ml-1 text-[15px] leading-[21px] text-ink">{proposal.why}</Text> : null}
      {canAnswer ? (
        <View className="flex-row gap-2.5">
          <View className="flex-1">
            <Button testID="proposal-decline" label="Ahora no" variant="secondary" disabled={busy} onPress={() => onAnswer('decline')} />
          </View>
          <View className="flex-1">
            <Button testID="proposal-add" label="Añadir" disabled={busy} onPress={() => onAnswer('add')} />
          </View>
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </View>
  );
}
