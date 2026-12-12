import { createContext, type ReactNode, useContext, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, Text, type TextProps, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Check, Checks, Icon } from '@/components/icons';
import { usePalette, useScheme } from '@/lib/theme';

// A message's bubble, as in WhatsApp (docs/plans/ready/chat-like-whatsapp.md,
// docs/plans/ready/chat-look.md): yours on the right in lavender, everyone
// else's on the left in white, agents included (decision 3), with no border and
// a faint shadow. The first of a run has its tail (a sharper top corner and a
// small wedge outside it), and in a group the sender's name in their colour.
// The time sits inside at the bottom right, with your ticks: one when sent, two
// blue once everyone else in the chat has read it. On text it sits on the last
// line when there is room, and the bubble takes the next line when there isn't:
// the text ends in a gap as wide as the stamp (StampRoom), and the stamp floats
// over that gap. The bubble is as wide as its longest line (HugText).

/** How wide the floating stamp of the bubble around is; null outside one. */
const StampWidth = createContext<number | null>(null);

/** Before the stamp has measured itself: about «12:34» and two ticks. */
const STAMP_GUESS = 52;
/** Between the text's last word and the stamp. */
const STAMP_GAP = 6;

/**
 * The room the floating stamp takes, put where the bubble's text ends: inside the last
 * Text, an inline gap at the end of its last line (it goes onto a line of its own when the
 * line is full, as WhatsApp's stamp does); outside a Text, a row of its own under the rest.
 * Nothing outside a bubble whose stamp floats.
 */
export function StampRoom({ inline = true }: { inline?: boolean }) {
  const width = useContext(StampWidth);
  if (width === null) return null;
  return <View testID="stamp-room" style={inline ? { width: width + STAMP_GAP, height: 10 } : { height: 14, width: width + STAMP_GAP, alignSelf: 'flex-end' }} />;
}

/**
 * A Text as wide as its longest line. Android measures wrapped text as wide as the room it
 * was offered, whatever its lines take, so a bubble of two short lines stood a hand wider
 * than its words (iOS and the web measure the lines). Once laid out, it takes the width of
 * its longest line, and measures again when `hugKey` (its words) or the window's width
 * changes. While a reply is still being written its words change on every piece; the last
 * width stays as a floor until the new one is measured, so the bubble only grows instead of
 * flicking wide and narrow. A narrower window drops it at once: it would run off the screen.
 */
export function HugText({ hugKey, style, onTextLayout, ...props }: TextProps & { hugKey: string }) {
  const room = useWindowDimensions().width;
  const [hug, setHug] = useState<{ key: string; room: number; width: number | null } | null>(null);
  if (Platform.OS !== 'android') return <Text style={style} onTextLayout={onTextLayout} {...props} />;
  const settled = hug?.key === hugKey && hug.room === room;
  const fit = settled ? (hug.width === null ? null : { width: hug.width }) : hug?.width && hug.room === room ? { minWidth: hug.width } : null;
  return (
    <Text
      {...props}
      style={fit ? [style, fit] : style}
      onTextLayout={(e) => {
        onTextLayout?.(e);
        if (settled) return;
        const lines = e.nativeEvent.lines;
        setHug({ key: hugKey, room, width: lines.length < 2 ? null : Math.ceil(Math.max(...lines.map((l) => l.width))) + 1 });
      }}
    />
  );
}

/** Yours: sent, or read by everyone else in the chat. */
export type Ticks = 'sent' | 'read';

/** The time and your ticks, as they sit in the bubble's corner. */
export function Stamp({ time, ticks, mine, edited }: { time: string; ticks?: Ticks | null; mine: boolean; edited?: boolean }) {
  const c = usePalette();
  const tone = mine ? 'text-mine-muted' : 'text-muted opacity-70';
  return (
    <View className="flex-row items-center" accessibilityLabel={`${edited ? 'Editado, ' : ''}${time}${ticks === 'read' ? ', leído' : ticks === 'sent' ? ', enviado' : ''}`}>
      {edited ? <Text className={`mr-1 text-[11px] ${tone}`}>editado</Text> : null}
      <Text className={`text-[11px] ${tone}`} style={{ fontVariant: ['tabular-nums'] }}>
        {time}
      </Text>
      {mine && ticks ? (
        <View className="ml-1">
          <Icon icon={ticks === 'read' ? Checks : Check} size={14} color={ticks === 'read' ? c.read : c.mineMuted} weight="bold" />
        </View>
      ) : null}
    </View>
  );
}

export function Bubble({
  mine,
  tail,
  name,
  nameColour,
  avatar,
  wide,
  fill,
  stamp,
  stampFloat,
  children,
  testID,
  accessibilityLabel,
  below,
  onLongPress,
}: {
  mine: boolean;
  /** The first of a run: the sharper corner, the name and the avatar. */
  tail: boolean;
  /** Someone else's name in a group, on the first of a run. */
  name?: string | null;
  nameColour?: string;
  /** Someone else's face on the first of a run; the column stays when it isn't. */
  avatar?: ReactNode;
  /** An agent's answer: lists and long text need the room. */
  wide?: boolean;
  /** As wide as it may be, whatever its text: a chart inside draws in the width it is given. */
  fill?: boolean;
  /** The time and ticks; nothing is drawn when absent (a bubble that carries its own, like a voice note's). */
  stamp?: ReactNode;
  /**
   * The bubble ends in text: the stamp floats at the bottom right, over the StampRoom the
   * children end with (on the text's last line when there is room, as in WhatsApp). Without
   * it the stamp takes a row of its own under the children.
   */
  stampFloat?: boolean;
  children: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  /** Under the bubble, on its side: its reactions. */
  below?: ReactNode;
  /** Holding it: the message menu (MessageMenu). */
  onLongPress?: () => void;
}) {
  const c = usePalette();
  const dark = useScheme() === 'dark';
  const [stampWidth, setStampWidth] = useState(STAMP_GUESS);
  const measureStamp = (e: LayoutChangeEvent) => {
    const w = Math.ceil(e.nativeEvent.layout.width);
    if (w !== stampWidth) setStampWidth(w);
  };
  const shape = mine ? `rounded-[18px] ${tail ? 'rounded-tr-[4px]' : ''} bg-mine` : `rounded-[18px] ${tail ? 'rounded-tl-[4px]' : ''} bg-theirs`;
  // Android's elevation draws badly under the tail, so it gets no shadow.
  const shadow = Platform.select({
    ios: { shadowColor: dark ? '#000000' : '#16151E', shadowOpacity: dark ? 0.5 : 0.14, shadowOffset: { width: 0, height: 1 }, shadowRadius: 0.6 },
    web: { boxShadow: `0 1px 0.6px rgba(${dark ? '0,0,0,0.5' : '22,21,30,0.14'})` },
  });
  return (
    <View testID={testID} className={`flex-row px-3 ${mine ? 'justify-end' : 'justify-start'} ${tail ? 'mt-2' : 'mt-0.5'}`}>
      {mine ? null : <View style={{ width: 30 }}>{tail ? avatar : null}</View>}
      <View className={`${mine ? 'items-end' : 'items-start ml-1'}`} style={fill ? { width: wide ? '88%' : '78%', maxWidth: 560 } : { maxWidth: wide ? '88%' : '78%' }}>
        <Pressable
          onLongPress={onLongPress}
          delayLongPress={350}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={onLongPress ? 'Mantén pulsado para reaccionar, responder y más' : undefined}
          accessibilityActions={onLongPress ? [{ name: 'longpress', label: 'Opciones del mensaje' }] : undefined}
          onAccessibilityAction={onLongPress ? () => onLongPress() : undefined}
          // max-w-full: it sizes to its content, and on iOS (Yoga) a row of a marker or
          // icon beside shrinking text (a list item, a card's title) asks for that
          // marker's width more than the column has. Capped, the row gets the
          // column's width and its text wraps inside it instead of off the screen.
          className={`${shape} max-w-full px-2.5 pb-1.5 pt-1.5 ${fill ? 'self-stretch' : ''}`}
          style={shadow}
        >
          {tail ? (
            <Svg testID="bubble-tail" width={9} height={12} viewBox="0 0 9 12" style={{ position: 'absolute', top: 0, ...(mine ? { right: -7 } : { left: -7 }) }}>
              <Path d={mine ? 'M0 0 H9 C6 1.5 2.5 6 0 12 Z' : 'M9 0 H0 C3 1.5 6.5 6 9 12 Z'} fill={mine ? c.mine : c.theirs} />
            </Svg>
          ) : null}
          {name && tail ? (
            <Text className="mb-0.5 text-footnote font-semibold" style={{ color: nameColour }} numberOfLines={1}>
              {name}
            </Text>
          ) : null}
          {!stamp ? (
            children
          ) : stampFloat ? (
            <>
              <StampWidth.Provider value={stampWidth}>{children}</StampWidth.Provider>
              <View testID="stamp-float" pointerEvents="none" onLayout={measureStamp} className="absolute bottom-1.5 right-2.5">
                {stamp}
              </View>
            </>
          ) : (
            <>
              {children}
              <View className="mt-0.5 self-end">{stamp}</View>
            </>
          )}
        </Pressable>
        {below}
      </View>
    </View>
  );
}
