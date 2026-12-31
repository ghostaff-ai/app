import type { AgentRun, Widget } from '@ghostaff/shared';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { ModalTouch } from '@/components/ModalTouch';
import { Archive, Icon, type IconComponent, PencilSimple, SquaresFour } from '@/components/icons';
import { BlockSurface, BlockView } from '@/components/photo/PhotoView';
import { runsBefore } from '@/components/photo/widget/HeadlinesBody';
import { RunsList } from '@/components/photo/widget/RunsList';
import { useColorVars } from '@/lib/theme';

// A widget opened whole (widget-look.md): a tile shows what fits its size; a tap shows all of its data, drawn as the
// full card, with what can be done with it at its foot.

function Action({ testID, icon, label, onPress }: { testID: string; icon: IconComponent; label: string; onPress: () => void }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} className="min-h-12 flex-row items-center px-1 active:opacity-60">
      <Icon icon={icon} size={20} />
      <Text className="ml-3 text-base text-ink">{label}</Text>
    </Pressable>
  );
}

export function WidgetDetail({
  widget,
  runs,
  onEdit,
  onAskChange,
  onArchive,
  onClose,
}: {
  widget: Widget | null;
  /** The agent's last runs, newest first: under its «Última ejecución», those before the one it tells. */
  runs?: AgentRun[];
  /** Undefined for whoever may only look. */
  onEdit?: (w: Widget) => void;
  onAskChange?: (w: Widget) => void;
  onArchive?: (w: Widget) => void;
  onClose: () => void;
}) {
  const themed = useColorVars();
  if (!widget) return <Modal visible={false} transparent />;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <ModalTouch>
        <View className="flex-1 justify-center px-5" style={themed}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onClose} className="absolute inset-0 bg-black/50" />
          <View testID="widget-detail" accessibilityViewIsModal className="self-center rounded-3xl bg-surface p-4" style={{ width: '100%', maxWidth: 520, maxHeight: '85%' }}>
            <Text accessibilityRole="header" className="mb-2 px-1 font-display text-title3 text-ink" numberOfLines={2}>
              {widget.name}
            </Text>
            <ScrollView>
              <BlockSurface value="card">
                <BlockView block={widget.block} />
              </BlockSurface>
              {widget.block.kind === 'headlines' && runs ? <RunsList runs={runsBefore(runs)} /> : null}
            </ScrollView>
            {onEdit ? (
              <View className="mt-1 border-t border-line pt-1">
                <Action testID="widget-detail-edit" icon={SquaresFour} label="Editar widget" onPress={() => onEdit(widget)} />
                {onAskChange ? <Action testID="widget-detail-change" icon={PencilSimple} label="Pedir un cambio" onPress={() => onAskChange(widget)} /> : null}
                {onArchive ? <Action testID="widget-detail-archive" icon={Archive} label="Archivar" onPress={() => onArchive(widget)} /> : null}
              </View>
            ) : null}
          </View>
        </View>
      </ModalTouch>
    </Modal>
  );
}
