import { Link, router, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { type AgentAppearance, spaceLook, unheardCount } from '@ghostaff/shared';
import { AgentFace } from '@/components/ghost/AgentFace';
import { Buildings, CaretDown, Icon, MapTrifold, SealCheck, SidebarSimple, User, UsersThree, type IconComponent } from '@/components/icons';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { useSidebarFolded } from '@/lib/desktopPrefs';
import { useAgents } from '@/lib/hooks/useAgents';
import { teamTree } from '@/lib/team/filters';
import { waitingNow } from '@/lib/deck';
import { useInbox } from '@/lib/hooks/useDecisions';
import { usePrograms } from '@/lib/hooks/usePrograms';
import { useTrayCount, useTrays } from '@/lib/hooks/useTrays';
import { desktopSection, EMPRESA_SECTIONS, type DesktopNav } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useProfile } from '@/lib/profile/ProfileContext';
import { lookOf } from '@/lib/team';
import { usePalette } from '@/lib/theme';

// The desktop's navigation (docs/plans/ongoing/desktop-web.md, decision 4): the
// phone's four tabs (three-tabs.md, roadmap.md), each with its tree under it, open only
// under the one you are in, so moving to another closes the last (Álvaro,
// 2026-12-17): Equipo's agents, Decisiones' trays with something waiting, and
// Empresa's sections as its page has them (Cerebro, IA, Herramientas, Personas).
// Plan has no tree: its milestones are the strip on top of its own page.
// The space's name on top opens the switcher, as on top of every tab
// on a phone.
//
// It folds to a rail of its icons (resizable-panes.md, decision 2), from the
// button at its foot, never to nothing, or the desktop would have no navigation: each icon keeps its name
// for a screen reader and, on hover or focus, as a tooltip (`webTip`), and
// Decisiones keeps its badge. The rail holds the four tabs only. This browser remembers it (lib/desktopPrefs.ts).

type Item = { nav: DesktopNav; href: Href; label: string; icon: IconComponent };
type Sub = { key: string; href: Href; label: string; leading: ReactNode; count?: number; /** How far in: a helper under its boss. */ depth?: number };

const initials = (name: string | null | undefined) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** A tooltip in the app's look (global.css, `[data-tip]`): react-native-web drops `title`, but draws `dataSet` as `data-*`. */
const webTip = (label: string) => ({ dataSet: { tip: label } }) as object;

// Above the columns beside it, so its tooltips aren't drawn under them (every
// react-native-web view stacks at z-index 0, and the columns come later).
const ABOVE_COLUMNS = { zIndex: 1 };

const FOLD = { open: 'Abrir la barra lateral', fold: 'Plegar la barra lateral' };

export function Sidebar() {
  const c = usePalette();
  const path = usePathname();
  const { active } = useActiveOrg();
  const { profile } = useProfile();
  const inbox = useInbox(active?.id ?? null);
  const { reload } = inbox;
  // The items waiting in the agents' trays count too (sede-and-trays.md); a tray that can't be read counts none.
  const trays = useTrayCount(active?.id ?? null);
  const { reload: reloadTrays } = trays;
  // Answering a decision or a tray's item happens on another route: count again on every move.
  useEffect(() => {
    void reload();
    void reloadTrays();
  }, [path, reload, reloadTrays]);
  const waiting = waitingNow(inbox.decisions) + trays.count;
  const look = spaceLook(active?.kind);
  const { seccion } = useGlobalSearchParams<{ seccion?: string }>();
  const { nav: current, sub: currentSub } = desktopSection(path, seccion);
  const [folded, setFolded] = useSidebarFolded();
  // Each tree is read only while it is open.
  const agents = useAgents(current === 'equipo' ? (active?.id ?? null) : null);
  const openTrays = useTrays(current === 'decisiones' ? (active?.id ?? null) : null);
  const openPrograms = usePrograms(current === 'decisiones' ? (active?.id ?? null) : null);
  const { reload: reloadAgents } = agents;
  const { reload: reloadOpenTrays } = openTrays;
  const { reload: reloadOpenPrograms } = openPrograms;
  // An agent hired, a tray emptied: both happen on another route.
  useEffect(() => {
    void reloadAgents();
    void reloadOpenTrays();
    void reloadOpenPrograms();
  }, [path, reloadAgents, reloadOpenTrays, reloadOpenPrograms]);

  const items: Item[] = [
    { nav: 'equipo', href: '/', label: 'Equipo', icon: UsersThree },
    { nav: 'decisiones', href: '/decisiones', label: 'Decisiones', icon: SealCheck },
    { nav: 'plan', href: '/plan', label: 'Plan', icon: MapTrifold },
    { nav: 'empresa', href: '/empresa', label: look.tab, icon: look.icon === 'person' ? User : Buildings },
  ];
  const ghost = (agent: { ghost: string; appearance?: AgentAppearance | null } | null | undefined) => <GhostPicture agent={agent} />;
  const trees: Record<DesktopNav, Sub[]> = {
    // A helper sits under the agent it answers to (agents-under-agents.md, decision 10).
    equipo: teamTree(agents.items).map(({ agent: a, depth }) => ({ key: a.id, href: `/chat/${a.id}`, label: a.name, leading: ghost(a), depth })),
    // Escuchar's programmes (escuchar.md) first, as the band above shows what plays; then the trays.
    decisiones: [
      ...openPrograms.programs.map((p) => ({ key: p.id, href: `/programa/${p.id}` as Href, label: p.name, leading: null, count: unheardCount(p) })),
      ...openTrays.trays.map((t) => ({ key: t.id, href: `/bandeja/${t.id}` as Href, label: t.title, leading: ghost(t.agent), count: t.items.length })),
    ],
    plan: [],
    empresa: EMPRESA_SECTIONS.map((s) => ({ key: s.id, href: `/empresa?seccion=${s.slug}`, label: s.label, leading: null })),
  };

  const foldButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={folded ? FOLD.open : FOLD.fold}
      onPress={() => setFolded(!folded)}
      className="h-11 w-11 items-center justify-center rounded-xl hover:bg-sunk"
      {...webTip(folded ? FOLD.open : FOLD.fold)}
    >
      <Icon icon={SidebarSimple} size={18} color={c.muted} />
    </Pressable>
  );

  if (folded)
    return (
      <View accessibilityRole="navigation" className="w-16 items-center border-r border-line bg-surface py-5" style={ABOVE_COLUMNS}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${active?.name ?? ''}. Cambiar de espacio`}
          onPress={() => router.push('/organizaciones')}
          className="h-11 w-11 items-center justify-center rounded-xl hover:bg-sunk"
          {...webTip(active?.name ?? '')}
        >
          {active ? <SpaceAvatar space={active} /> : null}
        </Pressable>
        <View className="mb-3" />

        {items.map((item) => {
          const on = item.nav === current;
          const badge = item.nav === 'decisiones' ? waiting : 0;
          return (
            <Link key={item.nav} href={item.href} asChild>
              <Pressable
                testID={`sidebar-${item.nav}`}
                accessibilityRole="link"
                // A label replaces what it holds for a screen reader, so the count goes in it.
                accessibilityLabel={badge > 0 ? `${item.label}, ${badge} te esperan` : item.label}
                aria-current={on ? 'page' : undefined}
                className={`mb-1 h-11 w-11 items-center justify-center rounded-xl ${on ? 'bg-sunk' : 'hover:bg-sunk'}`}
                {...webTip(item.label)}
              >
                <Icon icon={item.icon} size={18} color={on ? c.ink : c.muted} weight={on ? 'regular' : 'light'} />
                {badge > 0 ? (
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    className="absolute -right-0.5 -top-0.5 min-w-[18px] items-center rounded-full bg-waiting px-1"
                  >
                    <Text className="text-caption font-semibold text-on-waiting">{badge}</Text>
                  </View>
                ) : null}
              </Pressable>
            </Link>
          );
        })}

        <View className="flex-1" />

        {foldButton}
        {profile ? (
          <View className="mt-2 h-7 w-7 items-center justify-center rounded-full bg-sunk" {...webTip(profile.fullName)}>
            <Text className="text-xs font-semibold text-ink">{initials(profile.fullName)}</Text>
          </View>
        ) : null}
      </View>
    );

  return (
    <View accessibilityRole="navigation" className="w-60 border-r border-line bg-surface px-4 py-5" style={ABOVE_COLUMNS}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${active?.name ?? ''}. Cambiar de espacio`}
        onPress={() => router.push('/organizaciones')}
        className="mb-4 min-h-11 flex-row items-center rounded-xl border border-line bg-card px-3 py-2.5 hover:bg-sunk"
      >
        {active ? <SpaceAvatar space={active} /> : null}
        <Text className="ml-2.5 flex-1 font-display text-base text-ink" numberOfLines={1}>
          {active?.name}
        </Text>
        <Icon icon={CaretDown} size={14} color={c.muted} weight="bold" />
      </Pressable>

      {items.map((item) => {
        const on = item.nav === current;
        const badge = item.nav === 'decisiones' ? waiting : 0;
        return (
          <View key={item.nav}>
            <Link href={item.href} asChild>
              <Pressable
                testID={`sidebar-${item.nav}`}
                accessibilityRole="link"
                aria-current={on && !currentSub ? 'page' : undefined}
                aria-expanded={on}
                className={`mb-1 min-h-11 flex-row items-center rounded-xl px-3 py-2 ${on && !currentSub ? 'bg-sunk' : 'hover:bg-sunk'}`}
              >
                <Icon icon={item.icon} size={18} color={on ? c.ink : c.muted} weight={on ? 'regular' : 'light'} />
                <Text className={`ml-2.5 flex-1 text-sm text-ink ${on ? 'font-semibold' : ''}`} numberOfLines={1}>
                  {item.label}
                </Text>
                {badge > 0 ? (
                  <View accessibilityLabel={`${badge} te esperan`} className="min-w-5 items-center rounded-full bg-waiting px-1.5 py-0.5">
                    <Text className="text-xs font-semibold text-on-waiting">{badge}</Text>
                  </View>
                ) : null}
              </Pressable>
            </Link>
            {on && trees[item.nav].length ? (
              <View testID={`sidebar-tree-${item.nav}`} className="mb-2 ml-[21px] border-l border-line pl-2">
                {trees[item.nav].map((sub) => {
                  const here = sub.key === currentSub;
                  return (
                    // Empresa's sections are one page: back to it, not another on top (dismissTo).
                    <Link key={sub.key} href={sub.href} dismissTo={item.nav === 'empresa'} asChild>
                      <Pressable
                        testID={`sidebar-${item.nav}-${sub.key}`}
                        accessibilityRole="link"
                        aria-current={here ? 'page' : undefined}
                        className={`min-h-11 flex-row items-center rounded-lg px-2.5 ${here ? 'bg-sunk' : 'hover:bg-sunk'}`}
                        style={sub.depth ? { marginLeft: sub.depth * 16 } : undefined}
                      >
                        {sub.leading ? <View className="mr-2">{sub.leading}</View> : null}
                        <Text className={`flex-1 text-sm ${here ? 'font-semibold text-ink' : 'text-muted'}`} numberOfLines={1}>
                          {sub.label}
                        </Text>
                        {sub.count ? <Text className="text-xs text-muted">{sub.count}</Text> : null}
                      </Pressable>
                    </Link>
                  );
                })}
              </View>
            ) : null}
          </View>
        );
      })}

      <View className="flex-1" />

      <View className="mt-4 flex-row items-center pl-1">
        {profile ? (
          <>
            <View className="h-7 w-7 items-center justify-center rounded-full bg-sunk">
              <Text className="text-xs font-semibold text-ink">{initials(profile.fullName)}</Text>
            </View>
            <Text className="ml-2.5 flex-1 text-sm text-muted" numberOfLines={1}>
              {profile.fullName}
            </Text>
          </>
        ) : (
          <View className="flex-1" />
        )}
        <View className="-mr-2">{foldButton}</View>
      </View>
    </View>
  );
}

/** An agent's ghost, small, beside its name in a tree, dressed as it is. */
function GhostPicture({ agent }: { agent: { ghost: string; appearance?: AgentAppearance | null } | null | undefined }) {
  const look = lookOf(agent ?? { ghost: 'base' });
  return <AgentFace ghost={look.ghost} appearance={look.appearance} size={20} />;
}
