import { crashReport, usageScreenOf } from '@ghostaff/shared';
import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { Text, View } from 'react-native';
import { Button, Notice } from '@/components/ui';
import { colorVars, usePalette } from '@/lib/theme';
import { count } from '@/lib/usage';

// What a screen that failed to draw shows instead of a blank or red screen.
// expo-router renders it from a layout's `ErrorBoundary` export (app/_layout.tsx,
// app/(app)/_layout.tsx), with the error and a `retry` that draws the route again.
// Ported from Órdago's ErrorBoundary (apps/ordago-app/components/common/).
//
// No crash reporter yet: the signed-in layout passes the organisation and the path, so the crash is
// counted in the usage data (`screen_crashed`, crashReport: its kind, its first line made safe, a code).
// The same code is on the screen, so a screenshot finds the event. Before sign-in nothing is counted.
//
// The root layout's boundary sits outside its own providers, so this sets the
// colour variables itself instead of relying on the root view's.
export function CrashScreen({ error, retry, orgId = null, pathname = null }: ErrorBoundaryProps & { orgId?: string | null; pathname?: string | null }) {
  const report = useMemo(() => crashReport(error), [error]);
  useEffect(() => {
    console.error('A screen failed to render', error);
    if (orgId) count(orgId, 'screen_crashed', { screen: (pathname ? usageScreenOf(pathname) : null) ?? 'other', ...report });
  }, [error, orgId, pathname, report]);
  const c = usePalette();
  return (
    <View style={[{ flex: 1, backgroundColor: c.surface }, colorVars(c)]}>
      <Notice
        title="Algo ha fallado"
        body="No hemos podido mostrar esta pantalla. Vuelve a intentarlo."
        action={
          <View className="items-center">
            <Button label="Reintentar" onPress={() => void retry()} />
            <Text testID="crash-code" selectable className="mt-4 text-caption text-muted">
              Código {report.code}
            </Text>
          </View>
        }
      />
    </View>
  );
}
