import { Slot, usePathname } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { spaceLook } from '@ghostaff/shared';
import { Buildings, MapTrifold, SealCheck, User, UsersThree } from '@/components/icons';
import { SpacesMenu } from '@/components/SpacesMenu';
import { TabBar } from '@/components/TabBar';
import { waitingNow } from '@/lib/deck';
import { useInbox } from '@/lib/hooks/useDecisions';
import { useTrayCount } from '@/lib/hooks/useTrays';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';

// The four tabs (three-tabs.md, Álvaro 2026-11-23; Plan third since roadmap.md, 2026-12-18): Equipo, one
// row per agent opening its chat; Decisiones, what waits for you; Plan, the months ahead and the tasks;
// Empresa, the organisation with its Conexiones and Registro, called Perfil in a personal space (spaces.ts). Our own
// floating bar, icons only (components/TabBar.tsx). Everything else (a chat, a decision, an
// agent's page, the sheets) opens over the tabs, from the stack in ../_layout.tsx. A hold on the
// space's tab opens the spaces' menu right where you are (empresa-sections.md, decision 3).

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
  const waiting = waitingNow(inbox.decisions) + trays.count;
  const desktop = useIsDesktop();
  const look = spaceLook(active?.kind);
  const [spaces, setSpaces] = useState(false);
  // On a desktop the sidebar (../_layout.tsx) is the navigation: no tab bar.
  if (desktop) return <Slot />;
  return (
    <>
      <Tabs
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.surface } }}
        tabBar={({ state, emitter, navigateToTab }) => (
          <TabBar
            state={state}
            emitter={emitter}
            navigateToTab={navigateToTab}
            tabs={{
              index: { label: 'Equipo', icon: UsersThree },
              decisiones: { label: 'Decisiones', icon: SealCheck, waiting },
              plan: { label: 'Plan', icon: MapTrifold },
              empresa: {
                label: look.tab,
                icon: look.icon === 'person' ? User : Buildings,
                onHold: () => setSpaces(true),
                holdLabel: 'Cambiar de espacio',
              },
            }}
          />
        )}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="decisiones" />
        <Tabs.Screen name="plan" />
        <Tabs.Screen name="empresa" />
      </Tabs>
      <SpacesMenu open={spaces} onClose={() => setSpaces(false)} />
    </>
  );
}
