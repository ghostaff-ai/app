import { CHAT_MUTE_LENGTHS, CHAT_MUTE_NAMES, type ChatMuteLength } from '@ghostaff/shared';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { Bell, BellSlash, ChatCircleDots, Checks, Icon, PushPin } from '@/components/icons';
import { useColorVars, usePalette } from '@/lib/theme';

// What a chat held in Equipo offers, as in WhatsApp (chat-like-whatsapp.md, Álvaro 2026-12-12): «Fijar»,
// «Silenciar» (8 horas, 1 semana, Siempre) and «Marcar como no leído», each the person's own. The same
// card as a held message's menu (components/chat/MessageMenu.tsx).

export type ChatMenuAction =
  | { kind: 'pin'; pinned: boolean }
  | { kind: 'mute'; length: ChatMuteLength | null }
  | { kind: 'unread'; unread: boolean };

/** The chat the menu is open on, and what it can offer. */
export interface ChatMenuTarget {
  /** The agent's id; null is General. */
  agentId: string | null;
  name: string;
  /** Null when it can't be pinned: General, which is always on top. */
  pinned: boolean | null;
  muted: boolean;
  unread: boolean;
  /** It has a thread: a chat nobody has written in can't be marked unread, as opening it would never clear it. */
  hasThread: boolean;
}

export function ChatMenu({
  target,
  error,
  busy = false,
  onAction,
  onClose,
}: {
  target: ChatMenuTarget | null;
  /** What went wrong with the last choice, said next to it. */
  error: string | null;
  /** A choice is being saved: the rows wait, and a second tap does nothing. */
  busy?: boolean;
  onAction: (a: ChatMenuAction) => void;
  onClose: () => void;
}) {
  const c = usePalette();
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const [lengths, setLengths] = useState(false);
  useEffect(() => setLengths(false), [target?.agentId, target?.name]);

  const rows: Array<{ key: string; label: string; icon: typeof PushPin; run: () => void }> = [];
  if (target) {
    if (lengths) {
      for (const l of CHAT_MUTE_LENGTHS) rows.push({ key: `mute-${l}`, label: CHAT_MUTE_NAMES[l], icon: BellSlash, run: () => onAction({ kind: 'mute', length: l }) });
    } else {
      if (target.pinned !== null) {
        const pinned = target.pinned;
        rows.push({ key: pinned ? 'unpin' : 'pin', label: pinned ? 'Dejar de fijar' : 'Fijar', icon: PushPin, run: () => onAction({ kind: 'pin', pinned: !pinned }) });
      }
      rows.push(
        target.muted
          ? { key: 'unmute', label: 'Quitar silencio', icon: Bell, run: () => onAction({ kind: 'mute', length: null }) }
          : { key: 'mute', label: 'Silenciar', icon: BellSlash, run: () => setLengths(true) },
      );
      if (target.unread) rows.push({ key: 'read', label: 'Marcar como leído', icon: Checks, run: () => onAction({ kind: 'unread', unread: false }) });
      else if (target.hasThread) rows.push({ key: 'unread', label: 'Marcar como no leído', icon: ChatCircleDots, run: () => onAction({ kind: 'unread', unread: true }) });
    }
  }

  return (
    <Modal visible={target !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={themed} accessibilityLabel="Cerrar" onPress={onClose} className="flex-1 justify-center bg-black/50 px-6">
        <Pressable testID="chat-menu" onPress={() => {}} className="self-center" style={{ width: '100%', maxWidth: 360 }}>
          <View className="overflow-hidden rounded-2xl bg-card">
            <View className="flex-row items-center justify-between px-4 pb-1 pt-3">
              <Text accessibilityRole="header" className="text-footnote font-semibold text-muted">
                {lengths ? `Silenciar ${target?.name ?? ''} durante…` : target?.name}
              </Text>
              {busy ? <ActivityIndicator testID="chat-menu-busy" size="small" /> : null}
            </View>
            {rows.map((r) => (
              <Pressable
                key={r.key}
                testID={`chat-menu-${r.key}`}
                accessibilityRole="button"
                accessibilityLabel={r.label}
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={r.run}
                className={`min-h-12 flex-row items-center justify-between border-t border-line px-4 active:bg-sunk ${busy ? 'opacity-40' : ''}`}
              >
                <Text className="text-base text-ink">{r.label}</Text>
                <Icon icon={r.icon} size={20} color={c.muted} />
              </Pressable>
            ))}
          </View>
          {error ? (
            <Text testID="chat-menu-error" accessibilityLiveRegion="polite" className="mt-2 rounded-2xl bg-card px-4 py-3 text-footnote text-ink">
              {error}
            </Text>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
