import { router, Stack } from 'expo-router';
import { Pressable } from 'react-native';
import { spaceLook } from '@ghostaff/shared';
import { CaretLeft, Icon } from '@/components/icons';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { headerFor } from '@/lib/header';
import { useIsDesktop } from '@/lib/layout';
import { usePalette } from '@/lib/theme';

// Empresa (Perfil in a personal space) is a tab with its own stack (three-tabs.md, decision 11), so
// Conexiones, Registro, Memoria, Preguntas de Dirección, «Con quién trabajáis», «Tu cuenta», its «Notificaciones», «Añadir conexión» and a connection's page slide in
// over it, without the tab bar (lib/tabs.ts). Each page carries its own title; the header
// above it holds only the way back.
// On a desktop Conexiones' list stands beside its pages (components/
// DesktopListColumn.tsx) and is the way back, so they have no header there.

// A page opened from elsewhere (a link, a push) still has Empresa under it to go back to.
export const unstable_settings = { anchor: 'index' };

export default function EmpresaLayout() {
  const desktop = useIsDesktop();
  const header = headerFor(usePalette());
  const { active } = useActiveOrg();
  const beside = { headerShown: !desktop };
  return (
    <Stack
      screenOptions={({ navigation }) => ({
        ...header,
        // Opened with nothing under it (a link, a chat's card), a page would have no way back, and no tab bar either.
        ...(navigation.getState().index === 0 ? { headerLeft: () => <Back /> } : {}),
      })}
    >
      <Stack.Screen name="index" options={{ title: spaceLook(active?.kind).tab, headerShown: false }} />
      <Stack.Screen name="conexiones/index" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/anadir" options={{ title: '' }} />
      <Stack.Screen name="conexiones/[id]" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/ia/[provider]" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/clave" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/correo" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/google-cloud" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/banco" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/traderepublic" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/myinvestor" options={{ ...beside, title: '' }} />
      <Stack.Screen name="registro" options={{ title: '' }} />
      <Stack.Screen name="claves-lectura" options={{ title: '' }} />
      <Stack.Screen name="externos/index" options={{ title: '' }} />
      <Stack.Screen name="externos/[id]" options={{ title: '' }} />
      <Stack.Screen name="memoria" options={{ title: '' }} />
      <Stack.Screen name="preguntas" options={{ title: '' }} />
      <Stack.Screen name="editar" options={{ title: '' }} />
      <Stack.Screen name="cerrar" options={{ title: '' }} />
      <Stack.Screen name="persona/[id]" options={{ title: '' }} />
      <Stack.Screen name="cuenta" options={{ title: '' }} />
      <Stack.Screen name="borrar-cuenta" options={{ title: '' }} />
      <Stack.Screen name="notificaciones/index" options={{ title: '' }} />
      <Stack.Screen name="notificaciones/[org]" options={{ title: '' }} />
      <Stack.Screen name="notificaciones/hora" options={{ title: '' }} />
      <Stack.Screen name="notificaciones/preguntas" options={{ title: '' }} />
    </Stack>
  );
}

function Back() {
  return (
    <Pressable
      testID="back-to-empresa"
      accessibilityRole="button"
      accessibilityLabel="Atrás"
      hitSlop={8}
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/empresa'))}
      className="h-11 w-11 items-center justify-center active:opacity-60"
    >
      <Icon icon={CaretLeft} size={22} weight="bold" />
    </Pressable>
  );
}
