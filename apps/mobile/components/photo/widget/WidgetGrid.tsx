import type { Widget } from '@ghostaff/shared';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, type LayoutChangeEvent, PanResponder, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Icon, Minus } from '@/components/icons';
import { cellRect, columnsFor, edgeSpeed, landing, moved, packWidgets } from '@/components/photo/widget/grid';
import type { PageScroll } from '@/components/photo/widget/pageScroll';
import { WidgetTile } from '@/components/photo/widget/WidgetTile';
import { selection, tap } from '@/lib/haptics';
import { useReducedMotion } from '@/lib/motion';

// The widgets on their grid (widget-look.md): a tap opens one whole, held it offers what to do with it. In edit mode
// they wobble as iOS's do: a tap edits one, «–» puts it away, and one dragged follows the finger at once while the
// others make room. A finger on a widget is the widget's from the start, so the page holds still under it
// (`onDragging`); one beside them still scrolls the page, which also moves by itself under a widget at its edge.

const GAP = 12;
/** How far a finger moves before it is a drag and not a tap. */
const SLOP = 8;
const native = Platform.OS !== 'web';
/** On the web the browser would scroll, or select the words, before the drag is ours. */
const HELD = native ? null : ({ touchAction: 'none', userSelect: 'none', cursor: 'grab' } as object);

const keyOf = (w: Widget) => `${w.ref.kind}:${w.ref.title}`;

type Rect = ReturnType<typeof cellRect>;

function Wobble({ on, phase, children }: { on: boolean; phase: number; children: ReactNode }) {
  const turn = useRef(new Animated.Value(0)).current;
  const still = useReducedMotion();
  useEffect(() => {
    if (!on || still) {
      turn.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(turn, { toValue: 1, duration: 130, delay: phase, useNativeDriver: native }),
        Animated.timing(turn, { toValue: -1, duration: 260, useNativeDriver: native }),
        Animated.timing(turn, { toValue: 0, duration: 130, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [on, still, phase, turn]);
  const rotate = turn.interpolate({ inputRange: [-1, 1], outputRange: ['-1.2deg', '1.2deg'] });
  return <Animated.View style={{ transform: [{ rotate }] }}>{children}</Animated.View>;
}

/** A widget's place in edit mode: it goes to its new one when the others make room, unless the finger has it. */
function Slot({ rect, at, carried, busy, onTouch, children }: { rect: Rect; at: Animated.ValueXY; carried: boolean; busy: boolean; onTouch: () => void; children: ReactNode }) {
  const still = useReducedMotion();
  const { left: x, top: y } = rect;
  useLayoutEffect(() => {
    if (carried) return;
    if (still) {
      at.setValue({ x, y });
      return;
    }
    const go = Animated.spring(at, { toValue: { x, y }, speed: 20, bounciness: 4, useNativeDriver: native });
    go.start();
    return () => go.stop();
  }, [at, x, y, carried, still]);
  return (
    <Animated.View
      testID="widget-slot"
      onStartShouldSetResponderCapture={() => {
        onTouch();
        return false;
      }}
      style={[{ position: 'absolute', left: 0, top: 0, zIndex: carried ? 10 : 1, opacity: busy ? 0.5 : 1, transform: [...at.getTranslateTransform(), { scale: carried ? 1.05 : 1 }] }, HELD]}
    >
      {children}
    </Animated.View>
  );
}

export function WidgetGrid({
  widgets,
  editing,
  changing,
  onOpen,
  onHold,
  onEdit,
  onRemove,
  onReorder,
  onDragging,
  page,
}: {
  widgets: Widget[];
  editing: boolean;
  /** Its agent is at it, asked for a change. */
  changing: (w: Widget) => boolean;
  onOpen: (w: Widget) => void;
  /** Held outside edit mode; undefined where nothing can be changed. */
  onHold?: (w: Widget) => void;
  onEdit: (w: Widget) => void;
  onRemove: (w: Widget) => void;
  onReorder: (order: Widget[]) => void;
  onDragging?: (dragging: boolean) => void;
  /** The page it is on, to move it under a widget carried to its edge. */
  page?: PageScroll;
}) {
  // Until it is laid out, the window's width less the page's margins: the tiles are there from the first frame.
  const window = useWindowDimensions();
  const [laid, setWidth] = useState(0);
  const width = laid || Math.min(window.width, 720) - 40;
  const cols = columnsFor(width);

  // The one carried and where it would land. By its key: the photo may be read again meanwhile.
  const [drag, setDrag] = useState<{ key: string; to: number } | null>(null);
  const from = drag ? widgets.findIndex((w) => keyOf(w) === drag.key) : -1;
  const shown = useMemo(() => (drag && from >= 0 ? moved(widgets, from, drag.to) : widgets), [widgets, drag, from]);
  const { rects, height } = useMemo(() => {
    const { cells, rows } = packWidgets(shown.map((w) => w.size), cols);
    const unit = (width - GAP * (cols - 1)) / cols;
    return { rects: cells.map((c) => cellRect(c, width, cols, GAP)), height: rows > 0 ? rows * unit + (rows - 1) * GAP : 0 };
  }, [shown, width, cols]);

  const places = useRef(new Map<string, Animated.ValueXY>()).current;
  const placeOf = (key: string, r: Rect) => {
    let at = places.get(key);
    if (!at) places.set(key, (at = new Animated.ValueXY({ x: r.left, y: r.top })));
    return at;
  };
  // Out of edit mode each is laid out where it goes, so coming back starts from there.
  useEffect(() => {
    if (!editing) places.clear();
  }, [editing, places]);

  // The responder is made once: what it reads changes, so it reads it from here.
  const live = useRef({ widgets, shown, rects, width, cols, onEdit, onReorder, onDragging, page });
  live.current = { widgets, shown, rects, width, cols, onEdit, onReorder, onDragging, page };
  /** The widget the finger went down on, told by its slot before the grid is asked. */
  const pressed = useRef<string | null>(null);

  const { pan, stop } = useMemo(() => {
    let lifted: { key: string; to: number; rect: Rect; offset: number; dx: number; dy: number; y: number; view: { top: number; bottom: number } | null } | null = null;
    let frame: number | null = null;
    let last = 0;

    /** The carried one under the finger, and the others where they would be if it were dropped here. */
    const follow = () => {
      if (!lifted) return;
      const { widgets: ws, width: w, cols: c, page: p } = live.current;
      const index = ws.findIndex((x) => keyOf(x) === lifted!.key);
      if (index < 0) return;
      const x = lifted.rect.left + lifted.dx;
      const y = lifted.rect.top + lifted.dy + (p ? p.offset() - lifted.offset : 0);
      places.get(lifted.key)?.setValue({ x, y });
      const to = landing(ws, index, { x: x + lifted.rect.width / 2, y: y + lifted.rect.height / 2 }, { width: w, cols: c, gap: GAP });
      if (to === lifted.to) return;
      lifted.to = to;
      selection();
      setDrag({ key: lifted.key, to });
    };
    const roll = (now: number) => {
      if (!lifted) return;
      const speed = lifted.view ? edgeSpeed(lifted.y, lifted.view) : 0;
      if (speed) {
        live.current.page?.scrollBy((speed * Math.min(now - last, 50)) / 1000);
        follow();
      }
      last = now;
      frame = requestAnimationFrame(roll);
    };
    const lift = (key: string) => {
      const { widgets: ws, shown: now, rects: rs, page: p } = live.current;
      const at = now.findIndex((w) => keyOf(w) === key);
      if (at < 0) return;
      const mine = { key, to: ws.findIndex((w) => keyOf(w) === key), rect: rs[at]!, offset: p?.offset() ?? 0, dx: 0, dy: 0, y: 0, view: null };
      lifted = mine;
      tap();
      setDrag({ key, to: mine.to });
      if (!p) return;
      p.view((view) => {
        if (lifted === mine) lifted.view = view;
      });
      last = performance.now();
      frame = requestAnimationFrame(roll);
    };
    const end = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      lifted = null;
      if (pressed.current !== null) live.current.onDragging?.(false);
      pressed.current = null;
      setDrag(null);
    };
    return {
      stop: end,
      pan: PanResponder.create({
        // Asked before the slots: a new touch, on none of them yet.
        onStartShouldSetPanResponderCapture: () => {
          pressed.current = null;
          return false;
        },
        onStartShouldSetPanResponder: () => pressed.current !== null,
        // At once, not when it is lifted: by then iOS would have given the swipe to the page.
        onPanResponderGrant: () => live.current.onDragging?.(true),
        onPanResponderMove: (_e, g) => {
          if (!lifted && pressed.current !== null && Math.hypot(g.dx, g.dy) > SLOP) lift(pressed.current);
          if (!lifted) return;
          lifted.dx = g.dx;
          lifted.dy = g.dy;
          lifted.y = g.moveY;
          follow();
        },
        onPanResponderRelease: () => {
          const { widgets: ws, onEdit: edit, onReorder: reorder } = live.current;
          const index = ws.findIndex((w) => keyOf(w) === pressed.current);
          if (index >= 0 && !lifted) edit(ws[index]!);
          if (index >= 0 && lifted && lifted.to !== index) reorder(moved(ws, index, lifted.to));
          end();
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderTerminate: end,
      }),
    };
  }, [places]);
  // Leaving, or «Listo» with another finger, mid-drag lets the page go.
  useEffect(() => (editing ? stop : undefined), [editing, stop]);

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const busyLine = (
    <Text className="absolute bottom-2 right-3 text-caption font-semibold text-ink" style={{ opacity: 0.8 }}>
      Cambiándolo…
    </Text>
  );

  return (
    <View testID="widget-grid" onLayout={onLayout} style={{ height }} {...(editing ? pan.panHandlers : {})}>
      {width > 0
        ? // In the widgets' own order, whatever the drag shows: a view moved among its siblings would lose the touch.
          widgets.map((w, i) => {
            const key = keyOf(w);
            const r = rects[shown.indexOf(w)]!;
            const tile = <WidgetTile widget={w} width={r.width} height={r.height} />;
            const busy = changing(w);
            if (editing) {
              const carried = drag?.key === key;
              return (
                <Slot key={`edit:${key}`} rect={r} at={placeOf(key, r)} carried={carried} busy={busy} onTouch={() => (pressed.current = key)}>
                  <Wobble on={!carried} phase={(i % 3) * 60}>
                    <View testID="widget" accessible accessibilityRole="button" accessibilityLabel={w.name} accessibilityHint="Toca para editarlo, arrástralo para moverlo" onAccessibilityTap={() => onEdit(w)}>
                      {tile}
                    </View>
                    <Pressable
                      testID="widget-remove"
                      accessibilityRole="button"
                      accessibilityLabel={`Archivar ${w.name}`}
                      onPress={() => onRemove(w)}
                      hitSlop={10}
                      className="absolute -left-1.5 -top-1.5 h-6 w-6 items-center justify-center rounded-full bg-muted"
                    >
                      <Icon icon={Minus} size={14} color="#FFFFFF" weight="bold" />
                    </Pressable>
                  </Wobble>
                  {busy ? busyLine : null}
                </Slot>
              );
            }
            return (
              <View key={key} style={{ position: 'absolute', left: r.left, top: r.top, opacity: busy ? 0.5 : 1 }}>
                <Pressable
                  testID="widget"
                  accessibilityRole="button"
                  accessibilityLabel={w.name}
                  accessibilityHint={onHold ? 'Mantén pulsado para cambiarlo o archivarlo' : undefined}
                  accessibilityActions={onHold ? [{ name: 'longpress', label: 'Opciones del widget' }] : undefined}
                  onAccessibilityAction={onHold ? () => onHold(w) : undefined}
                  onPress={() => onOpen(w)}
                  onLongPress={
                    onHold
                      ? () => {
                          tap();
                          onHold(w);
                        }
                      : undefined
                  }
                  delayLongPress={350}
                >
                  {({ pressed: down }) => <View style={{ transform: [{ scale: down ? 0.97 : 1 }] }}>{tile}</View>}
                </Pressable>
                {busy ? busyLine : null}
              </View>
            );
          })
        : null}
    </View>
  );
}
