import { createContext, type ReactNode, type RefObject, useContext, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Group, Panel, type PanelImperativeHandle, Separator, useDefaultLayout, usePanelRef } from 'react-resizable-panels';
import { FoldedStrip, type PaneLabel } from '@/components/desktop/FoldedStrip';
import { CaretLeft, CaretRight, Icon, type IconComponent } from '@/components/icons';
import { FOLDED_PANE_WIDTH } from '@/lib/layout';

// A desktop's columns side by side, which drag wider and fold to a strip
// (docs/plans/ongoing/resizable-panes.md), on react-resizable-panels. Screens
// use these three, never the library, so changing it touches this file only.
// Panes.tsx is the native twin.

type Panels = Map<string, RefObject<PanelImperativeHandle | null>>;

const PanelsContext = createContext<Panels | null>(null);

function usePanels(): Panels {
  const panels = useContext(PanelsContext);
  if (!panels) throw new Error('Pane and PaneHandle go inside a PaneGroup');
  return panels;
}

/** Columns side by side; the browser remembers their widths and what is folded under `storageId`. */
export function PaneGroup({ storageId, children }: { storageId: string; children: ReactNode }) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({ id: storageId });
  const panels = useMemo<Panels>(() => new Map(), []);
  return (
    <PanelsContext.Provider value={panels}>
      <Group orientation="horizontal" defaultLayout={defaultLayout} onLayoutChanged={onLayoutChanged} style={{ flex: 1 }}>
        {children}
      </Group>
    </PanelsContext.Provider>
  );
}

/** One column. Sizes in pixels unless a string says otherwise (`maxSize="70%"`). */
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
  const panels = usePanels();
  const ref = usePanelRef();
  panels.set(id, ref);
  const [folded, setFolded] = useState(false);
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
      onResize={() => setFolded(ref.current?.isCollapsed() ?? false)}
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
  const panels = usePanels();
  const label = FOLD[pane];
  if (!label) throw new Error(`No fold label for the pane «${pane}»`);
  return (
    <button
      type="button"
      className="pane-fold"
      aria-label={label}
      title={label}
      // A press on the button folds; it must not start dragging the handle under it.
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => panels.get(pane)?.current?.collapse()}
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
