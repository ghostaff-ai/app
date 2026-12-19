import type { Widget } from '@ghostaff/shared';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, LayoutAnimation, useWindowDimensions, type LayoutChangeEvent, PanResponder, Platform, Pressable, Text, View } from 'react-native';
import { Icon, Minus } from '@/components/icons';
import { cellRect, columnsFor, moved, packWidgets, rectAt } from '@/components/photo/widget/grid';
import { WidgetTile } from '@/components/photo/widget/WidgetTile';
import { tap } from '@/lib/haptics';
import { useReducedMotion } from '@/lib/motion';

// The widgets on their grid (widget-look.md): a tap opens one whole, held it offers what to do with it. In edit mode
// they wobble as iOS's do: a tap edits one, «–» puts it away, and one held a moment follows the finger to its new
// place. Until then a swipe still scrolls the page; while one is carried the page holds still (`onDragging`).

const GAP = 12;
/** How long a finger rests on a wobbling widget before it is picked up, and how far it may move meanwhile. */
const PICK_MS = 220;
const SLOP = 8;

function Wobble({ on, phase, children }: { on: boolean; phase: number; children: React.ReactNode }) {
  const turn = useRef(new Animated.Value(0)).current;
  const still = useReducedMotion();
  useEffect(() => {
    if (!on || still) {
      turn.setValue(0);
      return;
    }
    const native = Platform.OS !== 'web';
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
}) {
  // Until it is laid out, the window's width less the page's margins: the tiles are there from the first frame.
  const window = useWindowDimensions();
  const [laid, setWidth] = useState(0);
  const width = laid || Math.min(window.width, 720) - 40;
  const cols = columnsFor(width);
  const { cells, rows } = useMemo(() => packWidgets(widgets.map((w) => w.size), cols), [widgets, cols]);
  const rects = useMemo(() => cells.map((c) => cellRect(c, width, cols, GAP)), [cells, width, cols]);
  const unit = (width - GAP * (cols - 1)) / cols;
  const height = rows > 0 ? rows * unit + (rows - 1) * GAP : 0;

  const [drag, setDrag] = useState<{ index: number; dx: number; dy: number; over: number | null } | null>(null);
  const grid = useRef<ComponentRef<typeof View>>(null);
  // The responder is made once: what it reads changes, so it reads it from here.
  const live = useRef({ editing, widgets, rects, onEdit, onReorder, onDragging });
  live.current = { editing, widgets, rects, onEdit, onReorder, onDragging };
  const touch = useRef<{ index: number | null; x: number; y: number; picked: boolean; timer: ReturnType<typeof setTimeout> | null }>({ index: null, x: 0, y: 0, picked: false, timer: null });

  const pan = useMemo(() => {
    const end = () => {
      const t = touch.current;
      if (t.timer) clearTimeout(t.timer);
      if (t.picked) live.current.onDragging?.(false);
      touch.current = { index: null, x: 0, y: 0, picked: false, timer: null };
      setDrag(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.editing,
      onPanResponderGrant: (e) => {
        const { pageX, pageY } = e.nativeEvent;
        grid.current?.measureInWindow((gx, gy) => {
          const x = pageX - gx;
          const y = pageY - gy;
          const index = rectAt(live.current.rects, x, y);
          touch.current = { ...touch.current, index, x, y };
          if (index === null) return;
          touch.current.timer = setTimeout(() => {
            touch.current.picked = true;
            tap();
            live.current.onDragging?.(true);
            setDrag({ index, dx: 0, dy: 0, over: null });
          }, PICK_MS);
        });
      },
      onPanResponderMove: (_e, g) => {
        const t = touch.current;
        if (!t.picked) {
          if (Math.abs(g.dx) > SLOP || Math.abs(g.dy) > SLOP) {
            if (t.timer) clearTimeout(t.timer);
            t.timer = null;
          }
          return;
        }
        const over = rectAt(live.current.rects, t.x + g.dx, t.y + g.dy);
        setDrag((d) => (d ? { ...d, dx: g.dx, dy: g.dy, over } : d));
      },
      onPanResponderRelease: (_e, g) => {
        const t = touch.current;
        const { widgets: ws, onEdit: edit, onReorder: reorder } = live.current;
        if (t.picked && t.index !== null) {
          const over = rectAt(live.current.rects, t.x + g.dx, t.y + g.dy);
          if (over !== null && over !== t.index) {
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            reorder(moved(ws, t.index, over));
          }
        } else if (t.index !== null && Math.abs(g.dx) <= SLOP && Math.abs(g.dy) <= SLOP) {
          edit(ws[t.index]!);
        }
        end();
      },
      // Until one is picked up, a swipe is the page's to scroll; once it is, it is the finger's.
      onPanResponderTerminationRequest: () => !touch.current.picked,
      onPanResponderTerminate: end,
    });
  }, []);

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));

  return (
    <View testID="widget-grid" ref={grid} onLayout={onLayout} style={{ height }} {...(editing ? pan.panHandlers : {})}>
      {width > 0
        ? widgets.map((w, i) => {
            const r = rects[i]!;
            const carried = drag?.index === i;
            const tile = <WidgetTile widget={w} width={r.width} height={r.height} />;
            const busy = changing(w);
            return (
              <View
                key={`${w.ref.kind}:${w.ref.title}`}
                style={{
                  position: 'absolute',
                  left: r.left,
                  top: r.top,
                  zIndex: carried ? 10 : 1,
                  opacity: busy ? 0.5 : 1,
                  transform: carried ? [{ translateX: drag.dx }, { translateY: drag.dy }, { scale: 1.05 }] : [],
                }}
              >
                {editing ? (
                  <Wobble on={!carried} phase={(i % 3) * 60}>
                    <View testID="widget" accessible accessibilityRole="button" accessibilityLabel={w.name} accessibilityHint="Toca para editarlo, mantén para moverlo" onAccessibilityTap={() => onEdit(w)}>
                      {tile}
                      {drag && drag.over === i && !carried ? <View pointerEvents="none" className="absolute inset-0 rounded-[22px] border-2 border-ink/40" /> : null}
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
                ) : (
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
                    {({ pressed }) => <View style={{ transform: [{ scale: pressed ? 0.97 : 1 }] }}>{tile}</View>}
                  </Pressable>
                )}
                {busy ? (
                  <Text className="absolute bottom-2 right-3 text-caption font-semibold text-ink" style={{ opacity: 0.8 }}>
                    Cambiándolo…
                  </Text>
                ) : null}
              </View>
            );
          })
        : null}
    </View>
  );
}
