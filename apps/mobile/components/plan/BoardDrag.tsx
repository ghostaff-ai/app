import type { PlanTask } from '@ghostaff/shared';
import { type ComponentRef, createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { type DropZoneRect, landingZone, type MoveTarget } from '@/lib/planBoard';

// Dragging a card on a desktop (plan-tab-v2.md, «Drag on the web without a new library»): pointer events, which
// react-native-web passes through, on the card; the places it can land (the columns, the strip's milestones, the
// blocks of «Por hito») register here and are measured in the window while the card moves, so a board that
// scrolls under the pointer still lands where it shows. A copy of the card follows the pointer; where it was
// stays, faded; the place under it gets a dashed outline. Escape puts it back. Only on the web: a phone or an
// iPad moves a card from its «Mover» sheet, which a desktop card has too, for the keyboard. The copy is small and
// hangs from the pointer, so the outline of the place under it stays in sight.

/** How far the pointer moves before a press becomes a drag, so a click still opens the card. */
const DRAG_FROM_PX = 5;
/** The copy under the pointer: no wider than this, and held near its corner, so the place under it shows. */
const COPY_WIDTH = 260;
const COPY_HOLD = { x: 20, y: 16 };

type ViewNode = ComponentRef<typeof View>;
type Box = { getBoundingClientRect(): { left: number; top: number; width: number; height: number } };
type Zone = { target: MoveTarget; node: () => Box | null };

interface Drag {
  register(key: string, zone: Zone): () => void;
  start(task: PlanTask, card: Box | null, at: { x: number; y: number }): void;
  /** True once after a drag ends on the card it started from: that click is not an open. */
  takeClick(): boolean;
  /** The card being dragged, and the place it would land on now. */
  active: string | null;
  over: string | null;
}

const DragContext = createContext<Drag | null>(null);

const rectOf = (box: Box) => {
  const r = box.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
};

/**
 * The board's drag: what a dropped card is moved to (`onDrop`), and how its copy under the pointer looks. Off
 * (`enabled` false) it adds nothing and every card is only pressed.
 */
export function BoardDrag({
  enabled,
  onDrop,
  ghost,
  children,
}: {
  enabled: boolean;
  onDrop: (task: PlanTask, target: MoveTarget) => void;
  ghost: (task: PlanTask) => ReactNode;
  children: ReactNode;
}) {
  const zones = useRef(new Map<string, Zone>());
  const [dragged, setDragged] = useState<{ task: PlanTask; width: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const root = useRef<ViewNode>(null);
  const copy = useRef<ViewNode>(null);
  const clicked = useRef(false);
  const end = useRef<(() => void) | null>(null);
  // Where the pointer is, and where on the card it took it: what places the copy.
  const pointer = useRef({ x: 0, y: 0, grabX: 0, grabY: 0 });
  const drop = useRef(onDrop);
  drop.current = onDrop;

  // Leaving the board mid-drag lets the window go.
  useEffect(() => () => end.current?.(), []);

  const register = useCallback((key: string, zone: Zone) => {
    zones.current.set(key, zone);
    return () => {
      if (zones.current.get(key) === zone) zones.current.delete(key);
    };
  }, []);

  const place = useCallback(() => {
    const node = copy.current as unknown as { style: CSSStyleDeclaration } | null;
    const base = root.current as unknown as Box | null;
    if (!node || !base) return;
    const r = rectOf(base);
    const p = pointer.current;
    node.style.transform = `translate(${p.x - p.grabX - r.x}px, ${p.y - p.grabY - r.y}px) rotate(1deg)`;
  }, []);

  const measured = useCallback((): (DropZoneRect & { key: string })[] => {
    const out: (DropZoneRect & { key: string })[] = [];
    for (const [key, z] of zones.current) {
      const node = z.node();
      if (node) out.push({ key, rect: rectOf(node), target: z.target });
    }
    return out;
  }, []);

  const start = useCallback(
    (task: PlanTask, card: Box | null, from: { x: number; y: number }) => {
      if (!enabled || Platform.OS !== 'web' || !card || end.current) return;
      const win = globalThis as unknown as Window;
      const cardRect = rectOf(card);
      pointer.current = { x: from.x, y: from.y, grabX: Math.min(from.x - cardRect.x, COPY_HOLD.x), grabY: Math.min(from.y - cardRect.y, COPY_HOLD.y) };
      let moving = false;
      let lastOver: string | null = null;
      let bodyStyle: { cursor: string; userSelect: string } | null = null;
      const landing = (x: number, y: number) => landingZone(task, measured(), { x, y });

      const onMove = (e: PointerEvent) => {
        if (!moving) {
          if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_FROM_PX) return;
          moving = true;
          const body = win.document.body.style;
          bodyStyle = { cursor: body.cursor, userSelect: body.userSelect };
          body.cursor = 'grabbing';
          body.userSelect = 'none';
          setDragged({ task, width: Math.min(cardRect.width, COPY_WIDTH) });
        }
        e.preventDefault();
        pointer.current = { ...pointer.current, x: e.clientX, y: e.clientY };
        place();
        const key = landing(e.clientX, e.clientY)?.key ?? null;
        if (key !== lastOver) setOver((lastOver = key));
      };
      const onUp = (e: PointerEvent) => {
        const zone = moving ? landing(e.clientX, e.clientY) : null;
        // The click that follows a drag on the card it started from is the drop, not an open. A drop elsewhere
        // has no click after it: the mark goes once the events of this release are over.
        clicked.current = moving;
        setTimeout(() => (clicked.current = false), 0);
        finish();
        if (zone) drop.current(task, zone.target);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && moving) finish();
      };
      const finish = () => {
        win.removeEventListener('pointermove', onMove);
        win.removeEventListener('pointerup', onUp);
        win.removeEventListener('pointercancel', finish);
        win.removeEventListener('keydown', onKey);
        if (bodyStyle) Object.assign(win.document.body.style, bodyStyle);
        end.current = null;
        setDragged(null);
        setOver(null);
      };
      end.current = finish;
      win.addEventListener('pointermove', onMove);
      win.addEventListener('pointerup', onUp);
      win.addEventListener('pointercancel', finish);
      win.addEventListener('keydown', onKey);
    },
    [enabled, measured, place],
  );

  // The copy exists from the render after the drag starts: put it under the pointer before showing it.
  useEffect(() => {
    if (!dragged) return;
    place();
    const node = copy.current as unknown as { style: CSSStyleDeclaration } | null;
    if (node) node.style.visibility = 'visible';
  }, [dragged, place]);

  const takeClick = useCallback(() => {
    const was = clicked.current;
    clicked.current = false;
    return was;
  }, []);

  const value = useMemo<Drag | null>(
    () => (enabled ? { register, start, takeClick, active: dragged?.task.id ?? null, over } : null),
    [enabled, register, start, takeClick, dragged, over],
  );

  return (
    <DragContext.Provider value={value}>
      <View ref={root} className="flex-1">
        {children}
        {dragged ? (
          <View
            ref={copy}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            // Hidden until the first move places it: drawn at the board's corner it would flash there.
            style={{ position: 'absolute', left: 0, top: 0, width: dragged.width, visibility: 'hidden', zIndex: 50 } as object}
          >
            {ghost(dragged.task)}
          </View>
        ) : null}
      </View>
    </DragContext.Provider>
  );
}

/** A place a card can be dropped on: its outline while a card is over it, and the ref that measures it. */
export function useDropZone(key: string, target: MoveTarget) {
  const drag = useContext(DragContext);
  const ref = useRef<ViewNode>(null);
  const wanted = useRef(target);
  wanted.current = target;
  const register = drag?.register;
  useEffect(() => {
    if (!register) return;
    return register(key, {
      get target() {
        return wanted.current;
      },
      node: () => ref.current as unknown as Box | null,
    });
  }, [register, key]);
  return { ref, over: !!drag?.active && drag.over === key, dragging: !!drag?.active };
}

/**
 * A card that can be dragged (not `locked`): what its press starts, whether it is the one being dragged (drawn
 * faded), and `opens()` for its press, false for the click a drag ends with.
 */
export function useDraggableCard(task: PlanTask, locked: boolean) {
  const drag = useContext(DragContext);
  const ref = useRef<ViewNode>(null);
  const start = drag?.start;
  const onPointerDown = useCallback(
    (e: { nativeEvent: { button?: number; pointerType?: string; clientX?: number; clientY?: number } }) => {
      const ev = e.nativeEvent;
      // A mouse's or a pen's main button. A finger on a touch screen scrolls the board instead.
      if (!start || ev.button !== 0 || ev.pointerType === 'touch' || ev.clientX === undefined || ev.clientY === undefined) return;
      start(task, ref.current as unknown as Box | null, { x: ev.clientX, y: ev.clientY });
    },
    [start, task],
  );
  const takeClick = drag?.takeClick;
  const opens = useCallback(() => !takeClick?.(), [takeClick]);
  if (!drag || locked) return { ref, draggable: false as const, dragging: false, opens };
  return { ref, draggable: true as const, dragging: drag.active === task.id, onPointerDown, opens };
}

