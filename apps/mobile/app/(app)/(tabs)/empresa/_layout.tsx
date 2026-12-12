import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { spaceLook } from '@ghostaff/shared';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { headerFor } from '@/lib/header';
import { useIsDesktop } from '@/lib/layout';
import { tabStackHeaderOptions } from '@/lib/tabs';
import { usePalette } from '@/lib/theme';

// Empresa (Perfil in a personal space) is a tab with its own stack (three-tabs.md, decision 11), so
// Conexiones, Registro, Memoria, Preguntas de Dirección, «Con quién trabajáis», «Tu cuenta», its «Notificaciones», «Añadir conexión» and a connection's page slide in
// over it and the tab bar stays. Each page carries its own title; the header
// above it holds only the way back.
// On a narrow web window the tab bar floats over the top of the page, so the
// header starts below it and the pages under it don't leave it room again
// (lib/tabs.ts).
// On a desktop Conexiones' list stands beside its pages (components/
// DesktopListColumn.tsx) and is the way back, so they have no header there.

export default function EmpresaLayout() {
  const desktop = useIsDesktop();
  const header = { ...headerFor(usePalette()), ...tabStackHeaderOptions(Platform.OS, desktop) };
  const { active } = useActiveOrg();
  const beside = { headerShown: !desktop };
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ title: spaceLook(active?.kind).tab, headerShown: false }} />
      <Stack.Screen name="conexiones/index" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/anadir" options={{ title: '' }} />
      <Stack.Screen name="conexiones/[id]" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/ia/[provider]" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/clave" options={{ ...beside, title: '' }} />
      <Stack.Screen name="conexiones/correo" options={{ ...beside, title: '' }} />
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
      <Stack.Screen name="cuenta" options={{ title: '' }} />
      <Stack.Screen name="notificaciones/index" options={{ title: '' }} />
      <Stack.Screen name="notificaciones/[org]" options={{ title: '' }} />
      <Stack.Screen name="notificaciones/hora" options={{ title: '' }} />
    </Stack>
  );
}
