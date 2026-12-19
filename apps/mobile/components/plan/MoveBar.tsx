import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { MoveNotice } from '@/lib/hooks/usePlan';

// What a move did, with «Deshacer» (plan-tab-v2.md): a dark bar at the bottom of the board for six seconds, above
// the tab bar on a phone. A move that failed says why in the same place, a little longer, with nothing to undo.

const SHOWN_MS = 6000;
const FAILED_MS = 9000;

export function MoveBar({ notice, bottom, desktop, onDismiss }: { notice: MoveNotice | null; bottom: number; desktop: boolean; onDismiss: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(onDismiss, notice.undo ? SHOWN_MS : FAILED_MS);
    return () => clearTimeout(t);
  }, [notice, onDismiss]);

  if (!notice) return null;
  return (
    <View pointerEvents="box-none" className="absolute inset-x-0 items-center px-4" style={{ bottom }}>
      <View
        testID="plan-move-bar"
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        className={`min-h-12 flex-row items-center gap-3 bg-ink py-1.5 pl-4 ${notice.undo ? 'pr-1.5' : 'pr-4'} ${desktop ? 'max-w-[560px] rounded-3xl' : 'w-full max-w-[560px] rounded-2xl'}`}
        style={{ boxShadow: '0 8px 28px rgba(12,10,40,0.24)' }}
      >
        <Text className="shrink text-[14px] leading-5 text-surface" numberOfLines={desktop ? 1 : 2}>
          {notice.text}
        </Text>
        {notice.undo ? (
          <Pressable
            testID="plan-move-undo"
            accessibilityRole="button"
            onPress={notice.undo}
            hitSlop={6}
            className="min-h-9 justify-center rounded-full px-3.5 active:opacity-60 hover:opacity-80"
          >
            <Text className="text-[14px] font-semibold text-surface underline">Deshacer</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
