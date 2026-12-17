import { type AgentPhoto, type Block, blockTitle, describeError, PHOTO_LIMITS } from '@ghostaff/shared';
import { movePhotoBlock } from '@ghostaff/shared/services';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CaretDown, CaretRight, Icon, Plus } from '@/components/icons';
import { PhotoView } from '@/components/photo/PhotoView';
import { ProposalView } from '@/components/photo/ProposalView';
import { WidgetBeingMade } from '@/components/photo/WidgetBeingMade';
import { WidgetSheet, type WidgetSheetFor } from '@/components/photo/WidgetSheet';
import { Button, ErrorText } from '@/components/ui';
import { useEngine } from '@/lib/hooks/useConnections';
import { asksAbout, type WidgetAsk } from '@/lib/widgetAsks';

// An agent's widgets, where a person changes them too (agent-photo.md, PR 5): what it proposes on top, with
// its «Añadir» and «Ahora no»; its widgets, each held to ask for a change or put it away; the ones being
// made; and those put away, folded at the end, to bring back.

export function Widgets({
  photo,
  agentId,
  agentName,
  canEdit,
  asks,
  onAsk,
  onAnswer,
  answering,
  answerError,
  onChanged,
  onMoved,
}: {
  photo: AgentPhoto | null;
  agentId: string;
  agentName: string;
  /** Whether the person may talk to the agent, which is what changing its widgets takes. */
  canEdit: boolean;
  /** What it has been asked for and is still making. */
  asks: WidgetAsk[];
  onAsk: (title: string | null, words: string) => Promise<void>;
  onAnswer: (answer: 'add' | 'decline') => void;
  answering: boolean;
  answerError: string | null;
  /** A widget was put away or brought back: read the photo again. */
  onChanged: () => Promise<void>;
  /** The same, said once it is done, to count it. */
  onMoved?: (move: 'archive' | 'restore') => void;
}) {
  const engine = useEngine();
  const [sheet, setSheet] = useState<WidgetSheetFor | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocks = photo?.blocks ?? [];
  const archived = photo?.archived ?? [];
  const proposal = photo?.proposal ?? null;
  const making = asks.filter((a) => a.title === null);
  const full = blocks.length >= PHOTO_LIMITS.blocks;

  const move = async (block: Block, to: 'archive' | 'restore') => {
    if (!engine) throw new Error('No hay conexión con Ghostaff.');
    await movePhotoBlock(engine, agentId, block, to);
    onMoved?.(to);
    await onChanged();
  };
  const restore = async (block: Block) => {
    setRestoring(true);
    setError(null);
    try {
      await move(block, 'restore');
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <View testID="agent-widgets" className="mt-4">
      <View className="mb-2 min-h-11 flex-row items-center justify-between">
        <Text accessibilityRole="header" className="ml-1 font-display text-title3 text-ink">
          Widgets
        </Text>
        {canEdit ? (
          <Pressable
            testID="widget-new"
            accessibilityRole="button"
            accessibilityLabel="Nuevo widget"
            disabled={full}
            accessibilityState={{ disabled: full }}
            onPress={() => setSheet({ kind: 'create' })}
            className={`h-11 w-11 items-center justify-center rounded-full bg-card active:opacity-60 ${full ? 'opacity-40' : ''}`}
          >
            <Icon icon={Plus} size={22} />
          </Pressable>
        ) : null}
      </View>

      {proposal ? (
        <View className="mb-4">
          <ProposalView proposal={proposal} agentName={agentName} canAnswer={canEdit} busy={answering} error={answerError} onAnswer={onAnswer} />
        </View>
      ) : null}
      {making.map((a) => (
        <WidgetBeingMade key={a.id} agentName={agentName} words={a.words} />
      ))}
      {photo && (blocks.length > 0 || photo.error) ? (
        <PhotoView photo={photo} agentName={agentName} onHold={canEdit ? (block) => setSheet({ kind: 'menu', block }) : undefined} changing={(block) => asks.some((a) => asksAbout(a, blockTitle(block)))} />
      ) : !proposal && !making.length ? (
        <View className="items-center rounded-2xl bg-card px-5 py-6">
          <Text className="text-center text-base text-muted">{canEdit ? `Dile a ${agentName} qué quieres tener siempre a la vista.` : `${agentName} aún no tiene widgets.`}</Text>
          {canEdit ? (
            <View className="mt-3">
              <Button label="Crear un widget" size="small" variant="secondary" onPress={() => setSheet({ kind: 'create' })} />
            </View>
          ) : null}
        </View>
      ) : null}
      {canEdit && full ? <Text className="ml-1 mt-1 text-caption text-muted">Ya hay {PHOTO_LIMITS.blocks}, el máximo: archiva uno para crear otro.</Text> : null}
      {canEdit && blocks.length ? <Text className="ml-1 mt-1 text-caption text-muted">Mantén pulsado un widget para cambiarlo o archivarlo.</Text> : null}

      {canEdit && archived.length ? (
        <View className="mt-4">
          <Pressable
            testID="widgets-archived"
            accessibilityRole="button"
            accessibilityState={{ expanded: showArchived }}
            onPress={() => setShowArchived((v) => !v)}
            className="min-h-11 flex-row items-center px-1 active:opacity-60"
          >
            <Icon icon={showArchived ? CaretDown : CaretRight} size={16} />
            <Text className="ml-2 text-footnote text-muted">Archivados ({archived.length})</Text>
          </Pressable>
          {showArchived
            ? archived.map((b, i) => (
                <View key={i} className="min-h-12 flex-row items-center justify-between border-t border-line px-1 py-1">
                  <Text className="mr-3 flex-1 text-base text-ink" numberOfLines={2}>
                    {blockTitle(b)}
                  </Text>
                  <Button label="Recuperar" size="small" variant="plain" disabled={restoring || full} onPress={() => void restore(b)} />
                </View>
              ))
            : null}
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <WidgetSheet open={sheet} agentName={agentName} onAsk={onAsk} onArchive={(b) => move(b, 'archive')} onChange={setSheet} onClose={() => setSheet(null)} />
    </View>
  );
}
