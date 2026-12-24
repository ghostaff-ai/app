import { Slot, usePathname } from 'expo-router';
import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { spaceLook } from '@ghostaff/shared';
import { Buildings, MapTrifold, SealCheck, User, UsersThree } from '@/components/icons';
import { SpacesMenu } from '@/components/SpacesMenu';
import { TabBar } from '@/components/TabBar';
import { waitingNow } from '@/lib/deck';
import { useInbox } from '@/lib/hooks/useDecisions';
import { useTrayCount } from '@/lib/hooks/useTrays';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { tabBarShown } from '@/lib/tabs';
import { usePalette } from '@/lib/theme';

// The four tabs (three-tabs.md, Álvaro 2026-11-23; Plan third since roadmap.md, 2026-12-18): Equipo, one
// row per agent opening its chat; Decisiones, what waits for you; Plan, the months ahead and the tasks;
// Empresa, the organisation with its Conexiones and Registro, called Perfil in a personal space (spaces.ts). Our own
// floating bar, icons only (components/TabBar.tsx). Everything else (a chat, a decision, an
// agent's page, the sheets) opens over the tabs, from the stack in ../_layout.tsx. A hold on the
// space's tab opens the spaces' menu right where you are (empresa-sections.md, decision 3).

/**
 * How many things wait for the person: the number on Decisiones. Counted again on coming to one of the four tabs,
 * always: a decision or a tray's item is answered on another screen, and an OK given in a chat tells nobody here.
 * What opens over the tabs hides the bar, so nothing is read for it. Equipo, Decisiones and Plan read the decisions
 * themselves each time they come into view, and this shows what they read (cache.ts); Empresa doesn't, so they are
 * read here for it.
 */
function useWaiting(): number {
  const { active } = useActiveOrg();
  const { decisions, reload } = useInbox(active?.id ?? null);
  // The items waiting in the agents' trays count too (sede-and-trays.md); a tray that can't be read counts none.
  const { count, reload: reloadTrays } = useTrayCount(active?.id ?? null);
  const path = usePathname();
  const last = useRef(path);
  useEffect(() => {
    // Mounting and changing organisation are read by the hooks above: only a move is read here.
    if (path === last.current) return;
    last.current = path;
    if (!tabBarShown(path)) return;
    void reloadTrays();
    if (path === '/empresa') void reload();
  }, [path, reload, reloadTrays]);
  return waitingNow(decisions) + count;
}

/** The phone's bar with its count. The count lives here, not in the layout: on a desktop there is no bar, and the sidebar counts. */
function PhoneTabBar({ onHoldSpace, ...bar }: Pick<BottomTabBarProps, 'state' | 'emitter' | 'navigateToTab'> & { onHoldSpace: () => void }) {
  const waiting = useWaiting();
  const look = spaceLook(useActiveOrg().active?.kind);
  return (
    <TabBar
      {...bar}
      tabs={{
        index: { label: 'Equipo', icon: UsersThree },
        decisiones: { label: 'Decisiones', icon: SealCheck, waiting },
        plan: { label: 'Plan', icon: MapTrifold },
        empresa: {
          label: look.tab,
          icon: look.icon === 'person' ? User : Buildings,
          onHold: onHoldSpace,
          holdLabel: 'Cambiar de espacio',
        },
      }}
    />
  );
}

export default function TabsLayout() {
  const c = usePalette();
  const desktop = useIsDesktop();
  const [spaces, setSpaces] = useState(false);
  // On a desktop the sidebar (../_layout.tsx) is the navigation: no tab bar.
  if (desktop) return <Slot />;
  return (
    <>
      <Tabs
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.surface } }}
        tabBar={({ state, emitter, navigateToTab }) => (
          <PhoneTabBar state={state} emitter={emitter} navigateToTab={navigateToTab} onHoldSpace={() => setSpaces(true)} />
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
