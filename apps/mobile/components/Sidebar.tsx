import { Link, router, usePathname, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { spaceLook } from '@ghostaff/shared';
import { Brain, Buildings, CaretDown, Icon, LinkSimple, SealCheck, SidebarSimple, Tray, User, UsersThree, type IconComponent } from '@/components/icons';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { useSidebarFolded } from '@/lib/desktopPrefs';
import { useInbox } from '@/lib/hooks/useDecisions';
import { useTrayCount } from '@/lib/hooks/useTrays';
import { desktopSection, type DesktopNav } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useProfile } from '@/lib/profile/ProfileContext';
import { usePalette } from '@/lib/theme';

// The desktop's navigation (docs/plans/ongoing/desktop-web.md, decision 4): the
// phone's three tabs (three-tabs.md), and under the space's own page
// (Empresa, or Perfil in a personal space) its Conexiones and Registro, one
// click away because a desk is where things are set up. The space's name on
// top opens the switcher, as on top of every tab on a phone.
//
// It folds to a rail of its icons (resizable-panes.md, decision 2), from the
// button at its foot, never to nothing, or the desktop would have no navigation: each icon keeps its name
// for a screen reader and, on hover or focus, as a tooltip (`webTip`), and
// Decisiones keeps its badge. This browser remembers it (lib/desktopPrefs.ts).

type Item = { nav: DesktopNav; href: Href; label: string; icon: IconComponent; under?: boolean };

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
  const waiting = inbox.decisions.filter((d) => !d.answer).length + trays.count;
  const look = spaceLook(active?.kind);
  const current = desktopSection(path).nav;
  const [folded, setFolded] = useSidebarFolded();

  const items: Item[] = [
    { nav: 'equipo', href: '/', label: 'Equipo', icon: UsersThree },
    { nav: 'decisiones', href: '/decisiones', label: 'Decisiones', icon: SealCheck },
    { nav: 'empresa', href: '/empresa', label: look.tab, icon: look.icon === 'person' ? User : Buildings },
    { nav: 'conexiones', href: '/empresa/conexiones', label: 'Conexiones', icon: LinkSimple, under: true },
    { nav: 'memoria', href: '/empresa/memoria', label: 'Memoria', icon: Brain, under: true },
    { nav: 'registro', href: '/empresa/registro', label: 'Registro', icon: Tray, under: true },
  ];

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
                    className="absolute -right-0.5 -top-0.5 min-w-4 items-center rounded-full bg-waiting px-1"
                  >
                    <Text className="text-[10px] font-semibold leading-4 text-white">{badge}</Text>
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
          <Link key={item.nav} href={item.href} asChild>
            <Pressable
              testID={`sidebar-${item.nav}`}
              accessibilityRole="link"
              aria-current={on ? 'page' : undefined}
              className={`mb-1 min-h-11 flex-row items-center rounded-xl px-3 py-2 ${item.under ? 'ml-5' : ''} ${on ? 'bg-sunk' : 'hover:bg-sunk'}`}
            >
              <Icon icon={item.icon} size={18} color={on ? c.ink : c.muted} weight={on ? 'regular' : 'light'} />
              <Text className={`ml-2.5 flex-1 text-sm text-ink ${on ? 'font-semibold' : ''}`} numberOfLines={1}>
                {item.label}
              </Text>
              {badge > 0 ? (
                <View accessibilityLabel={`${badge} te esperan`} className="min-w-5 items-center rounded-full bg-waiting px-1.5 py-0.5">
                  <Text className="text-xs font-semibold text-white">{badge}</Text>
                </View>
              ) : null}
            </Pressable>
          </Link>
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
