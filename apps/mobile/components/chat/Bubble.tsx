import { createContext, type ReactNode, useContext, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, Text, type TextProps, type TextStyle, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Check, Checks, Clock, Icon, WarningCircle } from '@/components/icons';
import { usePalette, useScheme } from '@/lib/theme';

// A message's bubble, as in WhatsApp (docs/plans/ongoing/chat-like-whatsapp.md,
// docs/plans/ongoing/chat-look.md): yours on the right in lavender, everyone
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

/** How wide the text inside the bubble around may be, at most; null outside one. */
const BubbleInner = createContext<number | null>(null);

/** Before the stamp has measured itself: about «12:34» and two ticks. */
const STAMP_GUESS = 52;
/** The stamp's height, and so the strip it takes under a text with no room beside its last word. */
const STAMP_HEIGHT = 14;
/** Between the text's last word and the stamp. */
const STAMP_GAP = 6;

/**
 * The room the floating stamp takes, put where the bubble's text ends: inside the last
 * Text, an inline gap at the end of its last line (it goes onto a line of its own when the
 * line is full, as WhatsApp's stamp does); outside a Text, a row of its own under the rest.
 * Nothing outside a bubble whose stamp floats. On Android a View inside a Text becomes a
 * character of the text («…a las 7￼»: what TalkBack and the end-to-end tests read), so there
 * the text makes its room itself, from its measured lines (HugText's `stamp`).
 */
export function StampRoom({ inline = true, beside = false }: { inline?: boolean; /** In a row of views, after its last one (no Text around). */ beside?: boolean }) {
  const width = useContext(StampWidth);
  const { fontScale } = useWindowDimensions();
  if (width === null || (inline && !beside && Platform.OS === 'android')) return null;
  return <View testID="stamp-room" style={inline ? { width: width + STAMP_GAP, height: 10 } : { height: STAMP_HEIGHT * fontScale, width: width + STAMP_GAP, alignSelf: 'flex-end' }} />;
}

/** What the text measured of itself, for the words and window it was laid out with. */
type Line = Parameters<NonNullable<TextProps['onTextLayout']>>[0]['nativeEvent']['lines'][number];
type Seen = { key: string; lines?: Line[]; width?: number; x?: number };
type Measured = Required<Seen>;

/**
 * The width a text takes from its measured lines: its longest line once wrapped and, with `stampWidth`, the room
 * for the floating stamp after its last line when the room it was offered allows, otherwise a strip under it.
 */
function fitOf(m: Measured, stampWidth: number | null, inner: number | null, fontScale: number): TextStyle | null {
  const widest = m.lines.length < 2 ? null : Math.ceil(Math.max(...m.lines.map((l) => l.width))) + 1;
  const next: TextStyle | null = widest === null ? null : { width: widest };
  if (stampWidth === null) return next;
  const last = m.lines[m.lines.length - 1];
  const need = Math.ceil((last ? last.x + last.width : 0) + STAMP_GAP + stampWidth) + 1;
  // Wrapped, Android laid it out as wide as it may be; one line took only its own width,
  // and may grow as far as the bubble's text may go, less where it starts (a list's marker).
  const may = widest !== null ? m.width : inner !== null ? inner - m.x - 2 : Infinity;
  if (need <= may) return widest !== null ? { width: Math.max(widest, need) } : { minWidth: need };
  return { ...(next ?? {}), paddingBottom: STAMP_HEIGHT * fontScale };
}

/**
 * A Text as wide as its longest line. Android measures wrapped text as wide as the room it
 * was offered, whatever its lines take, so a bubble of two short lines stood a hand wider
 * than its words (iOS and the web measure the lines). Once laid out, it takes the width of
 * its longest line, and measures again when `hugKey` (its words), the window's width or
 * the phone's text size changes. While a reply is still being written its words change on every piece; the last
 * width stays as a floor until the new one is measured, so the bubble only grows instead of
 * flicking wide and narrow. A narrower window drops it at once: it would run off the screen.
 *
 * With `stamp`, in a bubble whose stamp floats, it is the text the stamp ends on, and on
 * Android it makes the stamp's room from its lines (fitOf). The lines are measured once per
 * words and window, and the room is worked out from them on every render: the stamp measures
 * itself after the text, and Android doesn't lay the same words out again for it, so a room
 * that waited for a new measurement never came and the time covered the last word.
 */
export function HugText({ hugKey, stamp = false, style, onTextLayout, onLayout, ...props }: TextProps & { hugKey: string; stamp?: boolean }) {
  const { width: room, fontScale } = useWindowDimensions();
  const stampWidth = useContext(StampWidth);
  const inner = useContext(BubbleInner);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const floor = useRef<{ room: number; width: number } | null>(null);
  const seen = useRef<Seen>({ key: '' });
  if (Platform.OS !== 'android') return <Text style={style} onTextLayout={onTextLayout} onLayout={onLayout} {...props} />;
  const textKey = `${hugKey}|${room}|${fontScale}`;
  const settled = measured?.key === textKey;
  const fit = settled
    ? fitOf(measured, stamp ? stampWidth : null, inner, fontScale)
    : floor.current && floor.current.room === room
      ? { minWidth: floor.current.width }
      : null;
  if (settled) floor.current = typeof fit?.width === 'number' ? { room, width: fit.width } : null;
  // Only the layout it was given before it settled is its own: after, it is the width set here.
  const fresh = () => {
    if (seen.current.key !== textKey) seen.current = { key: textKey };
    return seen.current;
  };
  const keep = () => {
    const at = seen.current;
    if (at.key === textKey && at.lines && at.width !== undefined && at.x !== undefined) setMeasured({ key: at.key, lines: at.lines, width: at.width, x: at.x });
  };
  return (
    <Text
      {...props}
      style={fit ? [style, fit] : style}
      onLayout={(e) => {
        onLayout?.(e);
        if (settled) return;
        const at = fresh();
        at.width = e.nativeEvent.layout.width;
        at.x = e.nativeEvent.layout.x;
        keep();
      }}
      onTextLayout={(e) => {
        onTextLayout?.(e);
        if (settled) return;
        fresh().lines = e.nativeEvent.lines;
        keep();
      }}
    />
  );
}

/** Two taps closer than this are a double tap (Telegram's quick reaction). */
export const DOUBLE_TAP_MS = 300;

/**
 * A press handler that runs `action` on the second of two taps within DOUBLE_TAP_MS, for the bubble
 * itself: a link, a photo, a quote or an audio's buttons inside it take their own taps first, and a
 * single tap on the bubble does nothing, so nothing waits to see whether a second one comes.
 */
export function useDoubleTap(action?: () => void): (() => void) | undefined {
  const last = useRef(0);
  if (!action) return undefined;
  return () => {
    const now = Date.now();
    if (now - last.current < DOUBLE_TAP_MS) {
      last.current = 0;
      action();
    } else last.current = now;
  };
}

/** Yours: still being sent (a clock), not going by itself, sent, or read by everyone else in the chat. */
export type Ticks = 'sending' | 'failed' | 'sent' | 'read';

interface Stamped {
  time: string;
  ticks?: Ticks | null;
  edited?: boolean;
  /** The app it was imported from (importedFrom). */
  from?: string | null;
}

const TICK_WORDS: Record<Ticks, string> = { read: 'leído', sent: 'enviado', sending: 'enviando', failed: 'sin enviar' };

/** What the stamp says, for a screen reader: a bubble is read whole, by its label, so it goes in there too. */
export const stampWords = ({ time, ticks, edited, from }: Stamped) => [from ? `De ${from}` : null, edited ? 'Editado' : null, time, ticks ? TICK_WORDS[ticks] : null].filter(Boolean).join(', ');

/**
 * The time and your ticks, as they sit in the bubble's corner. At 11, below the type scale's smallest, as in WhatsApp:
 * it is on every message and must stay out of the words' way. It grows with the phone's text size, and the words make
 * room for it as it does.
 */
export function Stamp({ time, ticks, mine, edited, from }: Stamped & { mine: boolean }) {
  const c = usePalette();
  const tone = mine ? 'text-mine-muted' : 'text-muted';
  return (
    <View className="flex-row items-center" accessibilityLabel={stampWords({ time, ticks, edited, from })}>
      {from ? <Text className={`mr-1 text-[11px] ${tone}`}>{from}</Text> : null}
      {edited ? <Text className={`mr-1 text-[11px] ${tone}`}>editado</Text> : null}
      <Text className={`text-[11px] ${tone}`} style={{ fontVariant: ['tabular-nums'] }}>
        {time}
      </Text>
      {mine && ticks ? (
        <View className="ml-1">
          <Icon icon={ticks === 'read' ? Checks : ticks === 'sending' ? Clock : ticks === 'failed' ? WarningCircle : Check} size={14} color={ticks === 'read' ? c.read : ticks === 'failed' ? c.noText : c.mineMuted} weight="bold" />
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
  onDoubleTap,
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
  /** Two quick taps on it: 👍 (useMessageActions). */
  onDoubleTap?: () => void;
}) {
  const c = usePalette();
  const onPress = useDoubleTap(onDoubleTap);
  const dark = useScheme() === 'dark';
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [stampWidth, setStampWidth] = useState(STAMP_GUESS * fontScale);
  // The column's share of the row (px-3 each side, and the avatar's 30 plus ml-1 for theirs), less the bubble's px-2.5.
  const column = (windowWidth - 24 - (mine ? 0 : 34)) * (wide ? 0.88 : 0.78);
  const inner = (fill ? Math.min(column, 560) : column) - 20;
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
          testID="bubble"
          onPress={onPress}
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
              <StampWidth.Provider value={stampWidth}>
                <BubbleInner.Provider value={inner}>{children}</BubbleInner.Provider>
              </StampWidth.Provider>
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
