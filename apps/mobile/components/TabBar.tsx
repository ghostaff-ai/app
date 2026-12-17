import { usePathname } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconComponent } from '@/components/icons';
import { tap } from '@/lib/haptics';
import { TAB_BAR_HEIGHT, tabBarBottom, tabBarShown, useTabBarHidden } from '@/lib/tabs';
import { usePalette } from '@/lib/theme';

// The three tabs as a pill floating over the screen (empresa-sections.md, decision 1; Álvaro, 2026-12-17):
// icons only, each with its name for a screen reader, and a dot where something waits. Our own on every
// platform, so it looks the same and a hold on a tab is ours to hear (the phone's bar tells only taps).

export interface TabLook {
  label: string;
  icon: IconComponent;
  /** How many things wait in it: a dot, and the number read out. */
  waiting?: number;
  onHold?: () => void;
  /** What a hold does, for a screen reader. */
  holdLabel?: string;
}

export function TabBar({ state, emitter, navigateToTab, tabs }: Pick<BottomTabBarProps, 'state' | 'emitter' | 'navigateToTab'> & { tabs: Record<string, TabLook> }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const hidden = useTabBarHidden();
  const path = usePathname();
  if (hidden || !tabBarShown(path)) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: tabBarBottom(insets), alignItems: 'center' }}>
      <View
        testID="tab-bar"
        accessibilityRole="tablist"
        style={{ height: TAB_BAR_HEIGHT, borderColor: c.line, boxShadow: '0 8px 28px rgba(12, 10, 40, 0.16)' }}
        className="flex-row items-center gap-1 rounded-full border bg-card px-1.5"
      >
        {state.routes.map((route, i) => {
          const look = tabs[route.name];
          if (!look) return null;
          const on = state.index === i;
          const { onHold, waiting = 0 } = look;
          return (
            <Pressable
              key={route.key}
              testID={`tab-${route.name}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={waiting > 0 ? `${look.label}, ${waiting === 1 ? '1 te espera' : `${waiting} te esperan`}` : look.label}
              accessibilityActions={onHold ? [{ name: 'longpress', label: look.holdLabel }] : undefined}
              onAccessibilityAction={onHold ? (e) => e.nativeEvent.actionName === 'longpress' && onHold() : undefined}
              onPress={() => {
                const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!on && !e.defaultPrevented) navigateToTab(route.key);
              }}
              onLongPress={
                onHold
                  ? () => {
                      tap();
                      onHold();
                    }
                  : undefined
              }
              className={`h-[50px] w-[74px] items-center justify-center rounded-full active:opacity-60 ${on ? 'bg-sunk' : ''}`}
            >
              <Icon icon={look.icon} size={27} color={on ? c.ink : c.muted} weight={on ? 'fill' : 'regular'} />
              {waiting > 0 ? <View testID={`tab-dot-${route.name}`} className="absolute right-[19px] top-[9px] h-2.5 w-2.5 rounded-full bg-waiting" /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
