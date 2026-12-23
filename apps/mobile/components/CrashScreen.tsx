import { crashReport, usageScreenOf } from '@ghostaff/shared';
import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Loading, Notice } from '@/components/ui';
import { isMissingScreen, isOffline, mayReloadFor, reloadFor } from '@/lib/newVersion';
import { colorVars, usePalette } from '@/lib/theme';
import { count } from '@/lib/usage';

// What a screen that failed to draw shows instead of a blank or red screen.
// expo-router renders it from a layout's `ErrorBoundary` export (app/_layout.tsx,
// app/(app)/_layout.tsx) or, for one screen alone, from its `screenErrorBoundary` setting, with the
// error and a `retry` that draws the route again.
// Ported from Órdago's ErrorBoundary (apps/ordago-app/components/common/).
//
// No crash reporter yet: the signed-in layout passes the organisation and the path, so the crash is
// counted in the usage data (`screen_crashed`, crashReport: its kind, its first line made safe, a code).
// The same code is on the screen, so a screenshot finds the event. Before sign-in nothing is counted.
//
// A screen whose file a deploy took away (lib/newVersion.ts) isn't a crash: the page loads by itself, once.
//
// The root layout's boundary sits outside its own providers, so this sets the
// colour variables itself instead of relying on the root view's.
export function CrashScreen({ error, retry, orgId = null, pathname = null }: ErrorBoundaryProps & { orgId?: string | null; pathname?: string | null }) {
  const report = useMemo(() => crashReport(error), [error]);
  const missing = isMissingScreen(error);
  // Decided once: loading the page is remembered, which would answer differently on the next render.
  const [reloading] = useState(() => missing && mayReloadFor(error));
  useEffect(() => {
    if (reloading) void reloadFor(error);
  }, [error, reloading]);
  // Where it failed: it stays drawn while the person goes elsewhere, which isn't another crash.
  const failedAt = useRef(pathname);
  useEffect(() => {
    if (reloading) return;
    console.error('A screen failed to render', error);
    if (orgId) count(orgId, 'screen_crashed', { screen: (failedAt.current ? usageScreenOf(failedAt.current) : null) ?? 'other', ...report });
  }, [error, orgId, reloading, report]);
  const c = usePalette();
  const offline = missing && isOffline();
  if (reloading)
    return (
      <View style={[{ flex: 1, backgroundColor: c.surface }, colorVars(c)]}>
        <Loading />
      </View>
    );
  return (
    <View style={[{ flex: 1, backgroundColor: c.surface }, colorVars(c)]}>
      <Notice
        title={offline ? 'No hay conexión' : 'Algo ha fallado'}
        body={offline ? 'Comprueba tu conexión y vuelve a intentarlo.' : 'No hemos podido mostrar esta pantalla. Vuelve a intentarlo.'}
        action={
          <View className="items-center">
            <Button label="Reintentar" onPress={() => void (missing ? reloadFor(error) : retry())} />
            <Text testID="crash-code" selectable className="mt-4 text-caption text-muted">
              Código {report.code}
            </Text>
          </View>
        }
      />
    </View>
  );
}
