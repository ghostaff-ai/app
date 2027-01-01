import type { AgentAppearance } from '@ghostaff/shared';
import { FACE_WORDS, overFace } from '@ghostaff/shared';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { type AccessibilityActionEvent, type AccessibilityActionInfo, Pressable, Text, View } from 'react-native';
import { CardGhost } from '@/components/ghost/CardGhost';
import { Icon, type IconComponent, X } from '@/components/icons';
import type { GhostId } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// What a decision (FocusCard, CardBody) and a tray's item (TrayDeck) show first, drawn once so they look the same
// (decision-card-colours.md, decision 6): what is asked in a pill at the top, the question, a sentence beside the ghost
// of who asks, and under them, on a card the ghost looks over, what shows it.

/** The «×» of a card in focus. */
export function FocusClose({ onPress }: { onPress: () => void }) {
  return (
    <Pressable testID="focus-close" accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onPress} hitSlop={8} className="h-11 w-11 items-center justify-center rounded-full active:opacity-60">
      <Icon icon={X} size={24} weight="bold" />
    </Pressable>
  );
}

/** The top row: «×», and the card's look in words and an icon. */
export function FocusHeader({
  top,
  look,
  right,
  onClose,
}: {
  /** The room above it: the status bar. */
  top: number;
  look: { label: string; icon: IconComponent };
  right?: ReactNode;
  onClose: () => void;
}) {
  const c = usePalette();
  return (
    <View style={{ paddingTop: top }} className="flex-row items-center justify-between pl-2 pr-5">
      <FocusClose onPress={onClose} />
      <View className="shrink flex-row items-center gap-2">
        <View testID="card-look" className="min-h-9 shrink flex-row items-center gap-1.5 rounded-full bg-accent py-1 pl-3 pr-3.5">
          <Icon icon={look.icon} size={20} color={c.onAccent} weight="bold" />
          <Text numberOfLines={1} className="shrink text-[15px] font-semibold text-on-accent">{look.label}</Text>
        </View>
        {right}
      </View>
    </View>
  );
}

export function CardFace({
  title,
  context,
  asker,
  line,
  notice,
  answered,
  evidence,
  more,
  minHeight,
  onHeight,
  actions,
  onAction,
  ghostRef,
}: {
  title: string;
  context: string | null;
  asker: { name: string; ghost: GhostId; appearance: AgentAppearance | null };
  /** After the asker's name, on its line: when it is due, which of how many it is. */
  line?: ReactNode;
  /** Under that line. */
  notice?: string | null;
  /** Right under the question: the answer already given. */
  answered?: ReactNode;
  evidence?: ReactNode;
  /** «Saber más»: at the foot of the evidence, or alone without it. */
  more?: ReactNode;
  minHeight?: number;
  onHeight?: (height: number) => void;
  actions?: AccessibilityActionInfo[];
  onAction?: (e: AccessibilityActionEvent) => void;
  ghostRef?: Ref<ComponentRef<typeof View>>;
}) {
  return (
    <View testID="card-face" onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)} style={minHeight ? { minHeight } : undefined}>
      <Text
        accessibilityRole="header"
        accessibilityActions={actions}
        onAccessibilityAction={onAction}
        className={`mt-3.5 font-display tracking-[-0.4px] text-ink ${title.length > LONG_TITLE ? 'text-[23px] leading-[29px]' : 'text-[29px] leading-[34px]'}`}
        selectable
      >
        {title}
      </Text>
      {answered}

      <View className="mt-2 flex-row items-end gap-3">
        <View className="flex-1 pb-4">
          {context ? (
            <Text testID="context" className={`text-ink ${overFace(context, FACE_WORDS.context) ? 'text-base leading-[22px]' : 'text-[17px] leading-[23px]'}`} selectable>
              {context}
            </Text>
          ) : null}
          <Text testID="asker-line" className="mt-1.5 text-[14px] leading-[19px] text-muted">
            {asker.name}
            {line ? ', ' : null}
            {line}
          </Text>
          {notice ? <Text className="mt-1 text-[14px] leading-[19px] text-muted">{notice}</Text> : null}
        </View>
        {/* Looking over the card under it, which is drawn on top. */}
        <View style={evidence ? { marginBottom: -PEEK } : undefined}>
          <CardGhost ghost={asker.ghost} appearance={asker.appearance} boxRef={ghostRef} />
        </View>
      </View>

      {evidence ? (
        <View testID="card-evidence" className={`rounded-[26px] bg-card px-[18px] pt-4 ${more ? 'pb-1' : 'pb-4'}`}>
          {evidence}
          {more}
        </View>
      ) : more ? (
        <View className="mt-1 self-start rounded-full bg-card">{more}</View>
      ) : null}
    </View>
  );
}

/** How much of the ghost is behind the evidence. */
const PEEK = 16;
/** Past twelve words or so, the title is a size smaller, so it doesn't push the evidence down. */
const LONG_TITLE = 72;
