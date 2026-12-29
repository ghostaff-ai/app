import { Stack, usePathname, type ErrorBoundaryProps } from 'expo-router';
import { AvatarsProvider } from '@/lib/avatars';
import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { CloseButton } from '@/components/CloseButton';
import { CrashScreen } from '@/components/CrashScreen';
import { DesktopListColumn } from '@/components/DesktopListColumn';
import { NowPlayingBand, NowPlayingTop } from '@/components/player/NowPlaying';
import { bringScreensAhead } from '@/components/screensAhead';
import { Sidebar } from '@/components/Sidebar';
import { Button, Loading, Notice } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useAccountClosing } from '@/lib/accountClosing';
import { useAiConsent } from '@/lib/aiConsent';
import { useClosingSpaces } from '@/lib/closingSpaces';
import { useOnBack } from '@/lib/connection';
import { hasAiAccount } from '@/lib/connections';
import { useConnections } from '@/lib/hooks/useConnections';
import { useSendQueue } from '@/lib/hooks/useSendQueue';
import { useLaunchAside, useLaunchStep, useLaunchTiming } from '@/lib/waits';
import { useCountScreens } from '@/lib/hooks/useCountScreens';
import { useIsDesktop } from '@/lib/layout';
import { headerFor } from '@/lib/header';
import { useHeldLink } from '@/lib/hooks/useOpenedLink';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useProfile } from '@/lib/profile/ProfileContext';
import { useOpenPushTap } from '@/lib/push/PushProvider';
import { useOpenShare } from '@/lib/share/incoming';
import { usePalette } from '@/lib/theme';
import { useWallpapersReady } from '@/lib/wallpaperStore';

// Signed in. An account being deleted sees only its day and the way back (cuenta-cerrada): it belongs to no
// organisation, so only someone without one waits to know. Then the way in has five steps, each a guard: a profile first
// (bienvenida), then an organisation (empezar: create one or join one), then,
// for an owner, an AI account the agents can run on (conectar-ia), then, once per person, their yes to that
// AI getting their data (datos-ia, public-release.md), then the
// tabs (Equipo, Decisiones, Plan, Empresa: three-tabs.md, roadmap.md). A chat, a decision, an
// agent and the sheets open over the tabs. Creating and joining stay reachable
// later, from «Tus espacios», the sheet behind the space's name in
// Empresa. A member who isn't an owner can't connect one, so they get in and
// Equipo says what's missing.

// Opened cold on the web (a reload, a link, a push opened in a browser), a stacked screen still has
// the tabs beneath it, so its back arrow is there and leads to them. Without an anchor it was the
// only screen in the stack: no arrow, and no way back but the browser's.
// A screen that fails to draw shows it in its own place: the rest, the sidebar and the way back stay.
export const unstable_settings = { anchor: '(tabs)', screenErrorBoundary: ErrorBoundary };

// The same for what isn't a screen: a render crash once signed in stays inside the signed-in providers, so
// «Reintentar» draws the screens again without signing anyone out. Inside them, the crash is counted for the
// organisation on screen (CrashScreen).
export function ErrorBoundary(props: ErrorBoundaryProps) {
  const org = useActiveOrg();
  const pathname = usePathname();
  return <CrashScreen {...props} orgId={org.active?.id ?? null} pathname={pathname} />;
}

/** The screens of the way in: each leaves by itself once its step is done. */
const WAY_IN = new Set(['/entrar', '/bienvenida', '/empezar', '/crear-empresa', '/unirme', '/conectar-ia', '/datos-ia', '/cuenta-cerrada', '/espacio-cerrado']);

/** Those shown only while they are to do: once done, the router takes the person off them and onto `/`, over whatever opened meanwhile. */
const ONLY_WHILE_TO_DO = new Set(['/bienvenida', '/empezar', '/conectar-ia', '/datos-ia']);

/** On the web, how long after opening the app brings the files of the screens people visit next (screensAhead.ts). */
const SCREENS_AHEAD_MS = 1500;

export default function AppLayout() {
  const org = useActiveOrg();
  const me = useProfile();
  const header = headerFor(usePalette());
  // A modal's way out: an X on the right, not a back arrow (welcome-and-spaces.md).
  const modal = { presentation: 'modal', headerBackVisible: false, headerLeft: () => null, headerRight: () => <CloseButton /> } as const;
  const desktop = useIsDesktop();
  const closing = useAccountClosing();
  const closingSpaces = useClosingSpaces();
  const userId = useAuth().session?.user.id ?? null;
  const consent = useAiConsent(userId);
  const connections = useConnections(org.active?.id ?? null);
  // Wait for the connections only on the way in, and only for an owner, whom the AI gate is for: switching or
  // creating an organisation keeps the screens mounted and the gate follows once they're read.
  const seenConnections = useRef(false);
  if (connections.loaded || (org.active && org.active.role !== 'owner')) seenConnections.current = true;

  // Read from the device before any chat can be drawn, so none opens on one wallpaper and then shows another.
  const wallpapersReady = useWallpapersReady(userId);
  const waiting = !wallpapersReady || org.loading || me.loading || (!org.active && !(closing.known && closingSpaces.known)) || (!!org.active && !seenConnections.current) || (!!org.active && !consent.known && !consent.error);
  const error = me.error ?? org.error ?? (org.active ? null : (closing.error ?? closingSpaces.error));
  const hasProfile = !!me.profile;
  const closed = !org.active && !!closing.day;
  const inOrg = hasProfile && !!org.active;
  // An owner whose organisation has no AI account to run on connects one first.
  // If the connections can't be read, let them in: the engine still says what's missing.
  const needsAi =
    inOrg && org.active?.role === 'owner' && connections.loaded && !connections.error && !hasAiAccount(connections.items);
  // If their yes can't be read, let them in to what they have: what they write in a chat waits on the phone (useSendQueue)
  // until it is known, which useAiConsent goes on asking.
  const needsConsent = inOrg && !needsAi && consent.known && !consent.agreed;
  /** Past every step of the way in. */
  const inside = inOrg && !needsAi && !needsConsent;
  const screen = `/${usePathname().split('/')[1]}`;
  // A tapped push opens only past every step, with this Stack mounted and the last step gone from the screen: any
  // earlier, a guard below would redirect it away. Creating or joining another space, open from inside, holds nothing.
  const canOpen = !waiting && !error && inside && !ONLY_WHILE_TO_DO.has(screen);
  useOpenPushTap(canOpen);
  // Where each step sends someone who isn't there yet (or is past it).
  const step = closed ? '/cuenta-cerrada' : !hasProfile ? '/bienvenida' : !org.active ? (closingSpaces.mine.length ? '/espacio-cerrado' : '/empezar') : needsAi ? '/conectar-ia' : needsConsent ? '/datos-ia' : '/';
  // On a screen of the way in that isn't their step any more: it is about to go to the next, over whatever opens now.
  const moving = WAY_IN.has(screen) && screen !== step;
  // The link they opened before being let in, on top of the step or the tabs (openedLink.ts). After a tapped push,
  // which was the last thing they asked for and forgets it; before what was shared, which opens over it.
  const stage = waiting || error || moving ? 'loading' : closed ? 'closing' : !hasProfile ? 'unnamed' : inside ? 'in' : 'named';
  useHeldLink(stage, userId);
  // What another app shared into Ghostaff (Android) opens «Enviar a» at the same point.
  useOpenShare(canOpen);
  // Usage data (usage-data.md): a visit to a screen of the organisation, once past the way in.
  useCountScreens(!waiting && !error && inside ? (org.active?.id ?? null) : null);
  // Voice notes on their way go from any screen, what a closed app left included (sendQueue.ts), once they may reach an AI.
  useSendQueue(consent.agreed);
  // How long the app took to open on the person's screens, and on what (app-speed.md, step 3).
  const open = !waiting && !error && inside;
  // The person's own: their profile and, the first time, whether they said yes to the AI.
  useLaunchStep('profile', me.loading || (!!org.active && !consent.known && !consent.error));
  useLaunchStep('organizations', org.loading);
  useLaunchStep('connections', !!org.active && !seenConnections.current);
  useLaunchAside(!waiting && !open);
  useLaunchTiming(open, org.active?.id ?? null);
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const timer = setTimeout(() => {
      // One that fails is no loss: the visit itself asks for the file again, and says so if it fails there.
      for (const file of bringScreensAhead()) file.catch(() => {});
    }, SCREENS_AHEAD_MS);
    return () => clearTimeout(timer);
  }, [open]);

  const retry = () => {
    me.reload();
    org.reload();
    void closing.reload();
    void closingSpaces.reload();
    void consent.reload();
  };
  useOnBack(() => {
    if (error) retry();
  });

  if (waiting) return <Loading />;
  if (error)
    return (
      <Notice
        title="No hemos podido cargar tu cuenta"
        body={error}
        action={<Button label="Reintentar" onPress={retry} />}
      />
    );

  const stack = (
    <Stack screenOptions={header}>
      <Stack.Protected guard={inside} redirectTo={step}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: org.active?.name ?? '' }} />
        {/* A card in focus draws its own «×», on the dark (empresa-equipo-decision.md, decision 6). */}
        <Stack.Screen
          name="decision/[id]"
          // From its card in a chat it grows over the chat, which stays where it was (ZoomScreen).
          options={({ route }) => ({
            title: 'Decisión',
            headerShown: false,
            ...((route.params as { zoom?: string } | undefined)?.zoom ? { presentation: 'transparentModal' as const, animation: 'none' as const, contentStyle: { backgroundColor: 'transparent' } } : {}),
          })}
        />
        <Stack.Screen name="decision/accion/[id]" options={{ title: 'Te pide tu OK', headerShown: false }} />
        <Stack.Screen name="decision/foto/[agentId]" options={{ title: 'Propuesta', headerShown: false }} />
        <Stack.Screen name="bandeja/[id]" options={{ title: 'Bandeja', headerShown: false }} />
        <Stack.Screen name="programa/[id]" options={{ title: '' }} />
        <Stack.Screen name="memoria/[...path]" options={{ title: '' }} />
        <Stack.Screen name="cerebro/notas" options={{ title: '' }} />
        <Stack.Screen name="cerebro/archivos/index" options={{ title: '' }} />
        <Stack.Screen name="cerebro/archivos/[...path]" options={{ title: '' }} />
        <Stack.Screen name="cerebro/archivo/[...path]" options={{ title: '' }} />
        <Stack.Screen name="agente/[id]" options={{ title: '' }} />
        <Stack.Screen name="agente/[id]/ajustes" options={{ title: '' }} />
        <Stack.Screen name="agente/[id]/instrucciones" options={{ title: 'Instrucciones' }} />
        <Stack.Screen name="agente/[id]/memoria" options={{ title: '' }} />
        <Stack.Screen name="agente/[id]/notificaciones" options={{ title: 'Notificaciones' }} />
        <Stack.Screen name="agente/[id]/aspecto" options={{ title: 'Su aspecto' }} />
        <Stack.Screen name="agente/[id]/memoria/[...path]" options={{ title: '' }} />
        <Stack.Screen name="acceso/[id]" options={{ title: 'Quién lo ve' }} />
        <Stack.Screen name="responsable/[id]" options={{ title: 'Responde ante' }} />
        <Stack.Screen name="a-su-cargo/[id]" options={{ title: 'A su cargo' }} />
        <Stack.Screen name="horario/[id]" options={{ title: 'Cuándo trabaja' }} />
        <Stack.Screen name="autonomia/[id]" options={{ title: 'Qué decide solo' }} />
        <Stack.Screen name="herramientas/[id]" options={{ title: 'Herramientas' }} />
        <Stack.Screen name="conversacion/[id]" options={{ title: '' }} />
        <Stack.Screen name="chat/[agent]" options={{ title: '' }} />
        {/* The agent's browser, live: the page fills the screen under its own bar (browser-live-view.md). */}
        <Stack.Screen name="navegador/[handoff]" options={{ title: 'Navegador', headerShown: false }} />
        <Stack.Screen name="general" options={{ title: 'General' }} />
        <Stack.Screen name="archivos" options={{ title: 'Archivos' }} />
        <Stack.Screen name="fondo" options={{ title: 'Fondo de los chats' }} />
        <Stack.Screen name="info" options={{ title: 'Info. del chat' }} />
        <Stack.Screen name="importar-chat" options={{ title: 'Importar conversación' }} />
        <Stack.Screen name="tareas-programadas/[agent]" options={{ title: 'Tareas programadas' }} />
        <Stack.Screen name="tarea-programada" options={{ ...modal, title: 'Nueva tarea programada' }} />
        <Stack.Screen name="guia/[id]" options={{ title: '' }} />
        <Stack.Screen name="nuevo-agente" options={{ ...modal, title: 'Nuevo agente' }} />
        <Stack.Screen
          name="organizaciones"
          options={{ title: 'Tus espacios', presentation: 'formSheet', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true, headerShown: false }}
        />
        <Stack.Screen name="invitar" options={{ ...modal, title: 'Invitar' }} />
        <Stack.Screen name="compartir" options={{ title: 'Enviar a', presentation: 'modal', headerShown: false }} />
        {/* Plan's pages (roadmap.md, PR 2): a task and the proposals over the tab; writing one, a milestone or Trello as a sheet. */}
        <Stack.Screen name="plan/tarea/[id]" options={{ title: '' }} />
        <Stack.Screen name="plan/propuestas" options={{ title: 'Propuestas' }} />
        <Stack.Screen name="plan/nueva" options={{ ...modal, title: 'Nueva tarea' }} />
        <Stack.Screen name="plan/hito" options={{ ...modal, title: 'Nuevo hito' }} />
        <Stack.Screen name="plan/trello" options={{ ...modal, title: 'Traer de Trello' }} />
      </Stack.Protected>
      <Stack.Protected guard={needsAi} redirectTo={step}>
        <Stack.Screen name="conectar-ia" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={needsConsent} redirectTo={step}>
        <Stack.Screen name="datos-ia" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={closed} redirectTo={step}>
        <Stack.Screen name="cuenta-cerrada" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!hasProfile && !closed} redirectTo={step}>
        <Stack.Screen name="bienvenida" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={hasProfile && !org.active && !closed} redirectTo={step}>
        <Stack.Screen name="empezar" options={{ headerShown: false }} />
      </Stack.Protected>
      {/* Open from every step before the tabs, and for the whole of it: naming another owner may open another space. */}
      <Stack.Protected guard={!closed} redirectTo={step}>
        <Stack.Screen name="borrar-cuenta" options={{ ...modal, title: '' }} />
      </Stack.Protected>
      <Stack.Protected guard={inOrg} redirectTo={step}>
        {/* Over that modal, so modals too: on an iPhone neither would have a back arrow. */}
        <Stack.Screen name="personas" options={{ ...modal, title: '' }} />
        <Stack.Screen name="persona/[id]" options={{ ...modal, title: '' }} />
      </Stack.Protected>
      <Stack.Protected guard={hasProfile && !closed} redirectTo={step}>
        {/* A step of the way in before any space exists, a modal after (welcome-and-spaces.md). */}
        <Stack.Screen name="crear-empresa" options={{ headerShown: false, presentation: org.organizations.length ? 'modal' : 'card' }} />
        <Stack.Screen name="unirme" options={{ ...modal, title: 'Unirme a una empresa' }} />
        {/* A space its owner closed: the day and the way back, instead of its tabs (leave-and-export.md). */}
        <Stack.Screen name="espacio-cerrado" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );

  // On a desktop, once inside an organisation, the sidebar stands beside every
  // screen, and Conexiones' list beside the connection it opened
  // (docs/plans/ongoing/desktop-web.md; Equipo is the Sede, sede-and-trays.md);
  // the way in keeps the whole window.
  // Every face drawn inside an organisation can find its photo (lib/avatars.tsx).
  const orgId = org.active?.id ?? null;
  // What plays (escuchar.md) sits on top of every screen: a bar on a phone, a band across a computer's window.
  if (!desktop || !inside)
    return (
      <AvatarsProvider orgId={orgId}>
        <NowPlayingTop>{stack}</NowPlayingTop>
      </AvatarsProvider>
    );
  return (
    <AvatarsProvider orgId={orgId}>
      <View className="flex-1 bg-surface">
        <NowPlayingBand />
        <View className="flex-1 flex-row">
          <Sidebar />
          <DesktopListColumn>{stack}</DesktopListColumn>
        </View>
      </View>
    </AvatarsProvider>
  );
}
