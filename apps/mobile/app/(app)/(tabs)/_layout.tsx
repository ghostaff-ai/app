import { Slot, usePathname } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { spaceLook, type SpaceLook } from '@ghostaff/shared';
import { SpacesSheet } from '@/components/SpacesSheet';
import { useInbox } from '@/lib/hooks/useDecisions';
import { useTrayCount } from '@/lib/hooks/useTrays';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useTabHold } from '@/lib/tabHold';
import { useTabBarHidden } from '@/lib/tabs';
import { usePalette } from '@/lib/theme';

// The three tabs (three-tabs.md, Álvaro 2026-11-23): Equipo, one row per agent
// opening its chat; Decisiones, what waits for you; Empresa, the organisation
// with its Conexiones and Registro, called Perfil in a personal space (spaces.ts). Drawn by the phone itself (app-design.md,
// decision 25): the floating Liquid Glass bar on iOS 26, Material 3 on
// Android, light and dark, with the system's own symbols (decision 30).
// Everything else (a chat, a decision, an agent's page, the sheets) opens over
// the tabs, from the stack in ../_layout.tsx. A hold on the space's tab opens «Tus espacios»
// right where you are (hold-space-tab.md).

// The space's own tab: its system symbols, by the icon spaces.ts names.
const SPACE_SYMBOLS = {
  building: { sf: { default: 'building.2', selected: 'building.2.fill' }, md: 'business' },
  person: { sf: { default: 'person.crop.circle', selected: 'person.crop.circle.fill' }, md: 'account_circle' },
} as const satisfies Record<SpaceLook['icon'], unknown>;

export default function TabsLayout() {
  const c = usePalette();
  const { active } = useActiveOrg();
  const inbox = useInbox(active?.id ?? null);
  const { reload } = inbox;
  // The items waiting in the agents' trays count too (sede-and-trays.md); a tray that can't be read counts none.
  const trays = useTrayCount(active?.id ?? null);
  const { reload: reloadTrays } = trays;
  const path = usePathname();
  // A decision or a tray's item is answered on another screen: count again on every move.
  useEffect(() => {
    void reload();
    void reloadTrays();
  }, [path, reload, reloadTrays]);
  const waiting = inbox.decisions.filter((d) => !d.answer).length + trays.count;
  const desktop = useIsDesktop();
  const look = spaceLook(active?.kind);
  const [spaces, setSpaces] = useState(false);
  useTabHold(look.tab, () => setSpaces(true));
  // A decision in focus takes the whole screen (lib/tabs.ts).
  const hidden = useTabBarHidden();
  // On a desktop the sidebar (../_layout.tsx) is the navigation: no tab bar.
  if (desktop) return <Slot />;
  // On the web there is no system bar to borrow: the floating pill takes the page's colours.
  const web = Platform.OS === 'web';
  return (
    <>
      <NativeTabs
        hidden={hidden}
        tintColor={c.ink}
        iconColor={{ default: c.muted, selected: c.ink }}
        labelStyle={{ default: { color: c.muted }, selected: { color: c.ink } }}
        backgroundColor={web ? c.card : undefined}
        indicatorColor={web ? c.sunk : undefined}
      >
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Icon sf={{ default: 'person.3', selected: 'person.3.fill' }} md="groups" />
          <NativeTabs.Trigger.Label>Equipo</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="decisiones">
          <NativeTabs.Trigger.Icon sf={{ default: 'checkmark.seal', selected: 'checkmark.seal.fill' }} md="approval" />
          <NativeTabs.Trigger.Label>Decisiones</NativeTabs.Trigger.Label>
          {/* No child when nothing waits: expo-router turns any child into the badge's value, `hidden` or not, and showed a red 0. */}
          <NativeTabs.Trigger.Badge hidden={waiting === 0}>{waiting > 0 ? String(waiting) : undefined}</NativeTabs.Trigger.Badge>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="empresa">
          <NativeTabs.Trigger.Icon sf={SPACE_SYMBOLS[look.icon].sf} md={SPACE_SYMBOLS[look.icon].md} />
          <NativeTabs.Trigger.Label>{look.tab}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
      <SpacesSheet open={spaces} onClose={() => setSpaces(false)} />
    </>
  );
}
