import { type ComponentRef, useRef, useState } from 'react';
import { Modal, Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DotsThreeVertical, Icon, type IconComponent } from '@/components/icons';
import { ListRow, ListSection, RowIcon } from '@/components/ui';
import { useColorVars, usePalette } from '@/lib/theme';

// The three dots at the top right of a chat, as in WhatsApp: what is done less often (search the chat, its
// scheduled tasks) folds in here, so the header keeps one button beside it (Álvaro, 2026-12-18).

const WIDTH = 260;
const EDGE = 8;

export type ChatMenuItem = { key: string; title: string; subtitle?: string | null; icon: IconComponent; onPress: () => void };

export function ChatMenu({ items }: { items: ChatMenuItem[] }) {
  const c = usePalette();
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const { width } = useWindowDimensions();
  const button = useRef<ComponentRef<typeof Pressable>>(null);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  // Under the dots once measured; until then, under the header at the right.
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const close = () => setOpen(false);
  const top = place?.top ?? insets.top + 52;
  const right = place?.right ?? EDGE;
  if (items.length === 0) return null;
  return (
    <>
      <Pressable
        ref={button}
        testID="chat-menu"
        accessibilityRole="button"
        accessibilityLabel="Más opciones"
        onPress={() => {
          button.current?.measureInWindow((x, y, w, h) => setPlace({ top: y + h + 4, right: Math.max(EDGE, width - x - w) }));
          setOpen(true);
        }}
        hitSlop={6}
        className="min-h-11 min-w-11 items-center justify-center active:opacity-60"
      >
        <Icon icon={DotsThreeVertical} size={22} color={c.ink} weight="bold" />
      </Pressable>
      <Modal visible={open} transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={close}>
        <View style={themed} className="flex-1">
          <Pressable testID="chat-menu-backdrop" accessibilityRole="button" accessibilityLabel="Cerrar" onPress={close} className="absolute inset-0 bg-black/20" />
          <View style={{ position: 'absolute', top, right, width: WIDTH, maxWidth: '94%' }} className="overflow-hidden rounded-2xl bg-card">
            <ListSection flat>
              {items.map((item) => (
                <ListRow
                  key={item.key}
                  testID={`chat-menu-${item.key}`}
                  leading={<RowIcon icon={item.icon} />}
                  title={item.title}
                  subtitle={item.subtitle}
                  onPress={() => {
                    close();
                    item.onPress();
                  }}
                />
              ))}
            </ListSection>
          </View>
        </View>
      </Modal>
    </>
  );
}
