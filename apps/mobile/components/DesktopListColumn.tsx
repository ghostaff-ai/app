import { usePathname } from 'expo-router';
import { View } from 'react-native';
import { ConnectionsList } from '@/components/connections/ConnectionsList';
import { DESKTOP_LIST_WIDTH, desktopSection } from '@/lib/layout';

// On a desktop, Conexiones keeps its list beside the connection it opened
// (docs/plans/ongoing/desktop-web.md, decision 5): this column stands between
// the sidebar and the screen, outside the stack, so the list stays put (its
// scroll too) while the connection beside it changes. The list's own screen
// then shows only what to do with the empty space. Equipo has no list: it is
// the Sede (sede-and-trays.md).

export function DesktopListColumn() {
  const { list } = desktopSection(usePathname());
  if (!list) return null;
  return (
    <View accessibilityLabel="Conexiones" className="border-r border-line bg-surface" style={{ width: DESKTOP_LIST_WIDTH }}>
      <ConnectionsList />
    </View>
  );
}
