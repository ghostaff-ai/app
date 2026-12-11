import { createContext, type ReactNode, type RefObject, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Group, Panel, type PanelImperativeHandle, Separator, useDefaultLayout, usePanelRef } from 'react-resizable-panels';
import { FoldedStrip, type PaneLabel } from '@/components/desktop/FoldedStrip';
import { CaretLeft, CaretRight, Icon, type IconComponent } from '@/components/icons';
import { FOLDED_PANE_WIDTH } from '@/lib/layout';

// A desktop's columns side by side, which drag wider and fold to a strip
// (docs/plans/ongoing/resizable-panes.md), on react-resizable-panels. Screens
// use these three, never the library, so changing it touches this file only.
// Panes.tsx is the native twin.

/** The group's panes by id, and which of them are folded (a handle offers to fold only an open one). */
type Panels = {
  refs: Map<string, RefObject<PanelImperativeHandle | null>>;
  folded: ReadonlySet<string>;
  setFolded: (id: string, folded: boolean) => void;
};

const PanelsContext = createContext<Panels | null>(null);

function usePanels(): Panels {
  const panels = useContext(PanelsContext);
  if (!panels) throw new Error('Pane and PaneHandle go inside a PaneGroup');
  return panels;
}

// The fold buttons sit on the handle, and the library takes what reaches it.
// A press inside a handle's reach starts a drag (it listens on the document,
// before the press gets to the button) and its click is swallowed; but the
// library leaves alone a press already marked as handled, so the window, which
// hears it first, marks those on a fold button. And the handle's own keys
// (Enter folds the first pane, arrows resize) would answer a key meant for the
// button, so a key on a fold button stops there: Enter and Space press it.
const onFoldButton = (e: Event) => e.target instanceof Element && !!e.target.closest('.pane-fold');

function useFoldButtonsPressable() {
  useEffect(() => {
    const markPress = (e: PointerEvent) => {
      if (onFoldButton(e)) e.preventDefault();
    };
    const keepKey = (e: KeyboardEvent) => {
      if (onFoldButton(e)) e.stopPropagation();
    };
    window.addEventListener('pointerdown', markPress, true);
    window.addEventListener('keydown', keepKey, true);
    return () => {
      window.removeEventListener('pointerdown', markPress, true);
      window.removeEventListener('keydown', keepKey, true);
    };
  }, []);
}

/** How far either side of the line a handle answers the pointer: past the fold buttons' 22 px, so they stay shown under it. */
const HANDLE_REACH = { fine: 24, coarse: 24 };

/** Columns side by side; the browser remembers their widths and what is folded under `storageId`. */
export function PaneGroup({ storageId, children }: { storageId: string; children: ReactNode }) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({ id: storageId });
  const refs = useMemo<Panels['refs']>(() => new Map(), []);
  const [folded, setFoldedSet] = useState<ReadonlySet<string>>(new Set());
  const setFolded = useCallback((id: string, now: boolean) => {
    setFoldedSet((was) => {
      if (was.has(id) === now) return was;
      const next = new Set(was);
      if (now) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const panels = useMemo<Panels>(() => ({ refs, folded, setFolded }), [refs, folded, setFolded]);
  useFoldButtonsPressable();
  return (
    <PanelsContext.Provider value={panels}>
      <Group
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
        resizeTargetMinimumSize={HANDLE_REACH}
        style={{ flex: 1 }}
      >
        {children}
      </Group>
    </PanelsContext.Provider>
  );
}

/** One column. Sizes in pixels unless a string says otherwise (`maxSize="40%"`). */
export function Pane({
  id,
  label,
  icon,
  defaultSize,
  minSize,
  maxSize,
  keepPixelSize,
  testID,
  className,
  children,
}: {
  id: string;
  label: PaneLabel;
  icon: IconComponent;
  defaultSize?: number;
  minSize: number;
  maxSize?: string;
  /** Keep its width in pixels when the window changes, and let the others take the difference. */
  keepPixelSize?: boolean;
  testID?: string;
  className?: string;
  children: ReactNode;
}) {
  const { refs, folded: foldedPanes, setFolded } = usePanels();
  const ref = usePanelRef();
  refs.set(id, ref);
  const folded = foldedPanes.has(id);
  return (
    <Panel
      id={id}
      panelRef={ref}
      collapsible
      collapsedSize={FOLDED_PANE_WIDTH}
      defaultSize={defaultSize}
      minSize={minSize}
      maxSize={maxSize}
      groupResizeBehavior={keepPixelSize ? 'preserve-pixel-size' : 'preserve-relative-size'}
      onResize={() => setFolded(id, ref.current?.isCollapsed() ?? false)}
      style={{ display: 'flex' }}
    >
      {folded ? (
        <FoldedStrip label={label} icon={icon} onOpen={() => ref.current?.expand()} />
      ) : (
        <View testID={testID} className={`flex-1 ${className ?? ''}`}>
          {children}
        </View>
      )}
    </Panel>
  );
}

const FOLD: Record<string, string> = { desk: 'Plegar la mesa', chat: 'Plegar el chat' };

function FoldButton({ pane, icon }: { pane: string; icon: IconComponent }) {
  const { refs, folded } = usePanels();
  const label = FOLD[pane];
  if (!label) throw new Error(`No fold label for the pane «${pane}»`);
  if (folded.has(pane)) return null;
  return (
    <button
      type="button"
      className="pane-fold"
      aria-label={label}
      title={label}
      onClick={() => refs.get(pane)?.current?.collapse()}
    >
      <Icon icon={icon} size={14} />
    </button>
  );
}

/** The line between two panes: it drags, and on hover offers to fold either. */
export function PaneHandle({ before, after }: { before: string; after: string }) {
  return (
    <Separator className="pane-handle">
      <div className="pane-folds">
        <FoldButton pane={before} icon={CaretLeft} />
        <FoldButton pane={after} icon={CaretRight} />
      </div>
    </Separator>
  );
}
