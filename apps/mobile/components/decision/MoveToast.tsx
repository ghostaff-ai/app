import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';

/** After an answer in the deck or in a tray: what happened, and «Deshacer» while it can be, for a few seconds. */
export function MoveToast({ move, text, onUndo, onClose, undoID }: { move: unknown; text: string; onUndo?: () => void; onClose: () => void; undoID: string }) {
  useEffect(() => {
    const t = setTimeout(onClose, 6000);
    return () => clearTimeout(t);
  }, [move, onClose]);
  return (
    <View accessibilityLiveRegion="polite" className="flex-row items-center rounded-2xl bg-ink py-1 pl-4 pr-1">
      <Text className="flex-1 text-[15px] text-surface" numberOfLines={1}>
        {text}
      </Text>
      {onUndo ? (
        <Pressable testID={undoID} accessibilityRole="button" onPress={onUndo} hitSlop={6} className="min-h-11 justify-center px-3 active:opacity-60">
          <Text className="text-[15px] font-semibold text-surface">Deshacer</Text>
        </Pressable>
      ) : (
        <View className="min-h-11" />
      )}
    </View>
  );
}
