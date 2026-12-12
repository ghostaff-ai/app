import { usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { ConnectionsList } from '@/components/connections/ConnectionsList';
import { Pane, PaneGroup, PaneHandle } from '@/components/desktop/Panes';
import { desktopSection, LIST_PANES } from '@/lib/layout';

// On a desktop, Conexiones keeps its list beside the connection it opened
// (docs/plans/ongoing/desktop-web.md, decision 5): this column stands between
// the sidebar and the screen (`children`, the stack), outside the stack, so the
// list stays put (its scroll too) while the connection beside it changes. The
// list's own screen then shows only what to do with the empty space. Equipo has
// no list: it is the Sede (sede-and-trays.md).
//
// The list drags wider and folds (resizable-panes.md). The stack is a pane of
// the same group with or without the list, always in the same place, so
// opening or leaving Conexiones never remounts it.

export function DesktopListColumn({ children }: { children: ReactNode }) {
  const { list } = desktopSection(usePathname());
  const { storageId, list: listPane, page } = LIST_PANES;
  return (
    <PaneGroup storageId={storageId} panelIds={list ? [listPane.id, page.id] : [page.id]}>
      {list ? (
        <>
          <Pane {...listPane} folds keepPixelSize testID="desktop-list" className="bg-surface">
            <View accessibilityLabel="Conexiones" className="flex-1">
              <ConnectionsList />
            </View>
          </Pane>
          <PaneHandle before={listPane.id} />
        </>
      ) : null}
      <Pane {...page}>{children}</Pane>
    </PaneGroup>
  );
}
