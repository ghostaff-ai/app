import type { ChatMessage, ReportReason } from '@ghostaff/shared';
import { isAnswerMessage, messageText, quotePart } from '@ghostaff/shared';
import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { ModalTouch } from '@/components/ModalTouch';
import { EmojiPicker, QUICK_REACTIONS } from '@/components/chat/EmojiPicker';
import { QuotedPicture, QuotedWhat } from '@/components/chat/Quoted';
import { ReportMessage } from '@/components/chat/ReportMessage';
import { ArrowUUpLeft, Copy, CursorText, Flag, Icon, PencilSimple, PushPin, ShareFat, Trash } from '@/components/icons';
import { useColorVars, usePalette } from '@/lib/theme';

// What a held message offers, as in WhatsApp (docs/plans/ongoing/chat-like-whatsapp.md,
// phase 2): six quick reactions and any other emoji, then Responder, Copiar,
// Seleccionar texto (to copy only a part, SelectText), Reenviar a un agente,
// Fijar, and on your own, Editar (15 minutes, text only) and Eliminar (for
// everyone, after a confirmation). An agent's has Denunciar, to Ghostaff (public-release.md).

export type MenuAction = 'reply' | 'copy' | 'select' | 'forward' | 'pin' | 'unpin' | 'edit' | 'delete' | 'report';

const EDIT_WINDOW_MS = 15 * 60_000;

/** What a person may do with a message: their own text can be edited for 15 minutes; only their own can be deleted. */
export function actionsFor(m: ChatMessage, opts: { me?: string; canWrite: boolean; pinned: boolean; canForward: boolean; now?: number }): MenuAction[] {
  if (m.deletedAt) return [];
  const mine = m.authorKind === 'person' && m.authorUserId === opts.me;
  const voice = m.parts.some((p) => p.type === 'voice');
  const out: MenuAction[] = [];
  if (opts.canWrite) out.push('reply');
  if (messageText(m.parts).trim()) out.push('copy', 'select');
  if (opts.canForward) out.push('forward');
  if (opts.canWrite) out.push(opts.pinned ? 'unpin' : 'pin');
  if (mine && !voice && !isAnswerMessage(m) && (opts.now ?? Date.now()) - Date.parse(m.createdAt) < EDIT_WINDOW_MS) out.push('edit');
  if (mine) out.push('delete');
  if (m.authorKind === 'agent' && m.state !== 'working') out.push('report');
  return out;
}

const LABELS: Record<MenuAction, string> = {
  reply: 'Responder',
  copy: 'Copiar',
  select: 'Seleccionar texto',
  forward: 'Reenviar a un agente',
  pin: 'Fijar',
  unpin: 'Desfijar',
  edit: 'Editar',
  delete: 'Eliminar',
  report: 'Denunciar',
};

const ICONS = { reply: ArrowUUpLeft, copy: Copy, select: CursorText, forward: ShareFat, pin: PushPin, unpin: PushPin, edit: PencilSimple, delete: Trash, report: Flag };

export function MessageMenu({
  message,
  actions,
  myReaction,
  canReact,
  onReact,
  onAction,
  onReport,
  onClose,
}: {
  message: ChatMessage | null;
  actions: MenuAction[];
  /** The emoji you reacted with, if any: picking it again takes it away. */
  myReaction: string | null;
  canReact: boolean;
  onReact: (emoji: string | null) => void;
  onAction: (a: MenuAction) => void;
  /** Sends the report; what goes is said before a reason is picked. */
  onReport: (messageId: string, why: ReportReason) => Promise<void>;
  onClose: () => void;
}) {
  const c = usePalette();
  // A Modal on the web renders outside the root view, where the colour classes' variables live.
  const themed = useColorVars();
  const [more, setMore] = useState(false);
  const [sure, setSure] = useState(false);
  const [reporting, setReporting] = useState(false);
  const close = () => {
    setMore(false);
    setSure(false);
    setReporting(false);
    onClose();
  };
  const react = (e: string) => {
    onReact(e === myReaction ? null : e);
    close();
  };
  return (
    <Modal visible={message !== null} transparent animationType="fade" onRequestClose={close}>
      <ModalTouch>
        <Pressable style={themed} accessibilityLabel="Cerrar" onPress={close} className="flex-1 justify-center bg-black/50 px-6">
          <Pressable onPress={() => {}} className="self-center" style={{ width: '100%', maxWidth: 360 }}>
            {canReact ? (
              <View testID="quick-reactions" className="mb-2 flex-row items-center justify-between self-start rounded-full bg-card px-2 py-1">
                {QUICK_REACTIONS.map((e) => (
                  <Pressable
                    key={e}
                    accessibilityRole="button"
                    accessibilityLabel={`Reaccionar con ${e}`}
                    accessibilityState={{ selected: e === myReaction }}
                    onPress={() => react(e)}
                    className={`h-11 w-11 items-center justify-center rounded-full ${e === myReaction ? 'bg-sunk' : ''} active:opacity-60`}
                  >
                    <Text style={{ fontSize: 26 }}>{e}</Text>
                  </Pressable>
                ))}
                <Pressable accessibilityRole="button" accessibilityLabel="Más emojis" onPress={() => setMore((m) => !m)} className="h-11 w-11 items-center justify-center rounded-full bg-sunk active:opacity-60">
                  <Text className="text-xl text-muted">+</Text>
                </Pressable>
              </View>
            ) : null}
            {more ? (
              <View className="mb-2 overflow-hidden rounded-2xl">
                <EmojiPicker onPick={react} height={260} />
              </View>
            ) : null}
            {message ? (
              <Held message={message} />
            ) : null}
            {reporting && message ? (
              <ReportMessage message={message} onReport={(why) => onReport(message.id, why)} onClose={close} />
            ) : sure ? (
              <View className="overflow-hidden rounded-2xl bg-card">
                <Text className="px-4 pt-3 text-base text-ink">¿Eliminar este mensaje para todos?</Text>
                <View className="flex-row justify-end gap-2 p-2">
                  <Pressable accessibilityRole="button" onPress={() => setSure(false)} className="min-h-11 justify-center px-4 active:opacity-60">
                    <Text className="text-base text-muted">Cancelar</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Eliminar para todos"
                    onPress={() => {
                      onAction('delete');
                      close();
                    }}
                    className="min-h-11 justify-center px-4 active:opacity-60"
                  >
                    <Text className="text-base font-semibold text-no">Eliminar</Text>
                  </Pressable>
                </View>
              </View>
            ) : actions.length ? (
              <View className="overflow-hidden rounded-2xl bg-card">
                {actions.map((a, i) => (
                  <Pressable
                    key={a}
                    accessibilityRole="button"
                    accessibilityLabel={LABELS[a]}
                    onPress={() => {
                      if (a === 'delete') {
                        setSure(true);
                        return;
                      }
                      if (a === 'report') {
                        setReporting(true);
                        return;
                      }
                      onAction(a);
                      close();
                    }}
                    className={`min-h-12 flex-row items-center justify-between px-4 active:bg-sunk ${i > 0 ? 'border-t border-line' : ''}`}
                  >
                    <Text className={`text-base ${a === 'delete' ? 'text-no' : 'text-ink'}`}>{LABELS[a]}</Text>
                    <Icon icon={ICONS[a]} size={20} color={a === 'delete' ? c.no : c.muted} />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </Pressable>
        </Pressable>
      </ModalTouch>
    </Modal>
  );
}

/** The message held, small: its words, and what else it carries as a reply names it («Foto», with the photo). */
function Held({ message }: { message: ChatMessage }) {
  const quote = quotePart(message);
  const voice = quote.kind === 'voice';
  const words = voice ? 'Nota de voz' : quote.text;
  return (
    <View className="mb-2 flex-row items-center overflow-hidden rounded-2xl bg-card" accessibilityElementsHidden>
      <View className="flex-1 px-3 py-2">
        <Text className="text-footnote font-semibold text-muted">{message.authorName}</Text>
        {voice ? null : <QuotedWhat quote={{ ...quote, text: '' }} lines={1} />}
        {words ? (
          <Text className="text-base text-ink" numberOfLines={4}>
            {words}
          </Text>
        ) : null}
      </View>
      <QuotedPicture quote={quote} />
    </View>
  );
}
