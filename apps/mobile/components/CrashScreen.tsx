import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Button, Notice } from '@/components/ui';
import { colorVars, usePalette } from '@/lib/theme';

// What a screen that failed to draw shows instead of a blank or red screen.
// expo-router renders it from a layout's `ErrorBoundary` export (app/_layout.tsx,
// app/(app)/_layout.tsx), with the error and a `retry` that draws the route again.
// Ported from Órdago's ErrorBoundary (apps/ordago-app/components/common/).
//
// The root layout's boundary sits outside its own providers, so this sets the
// colour variables itself instead of relying on the root view's.
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    // No crash reporter yet: the log is what there is.
    console.error('A screen failed to render', error);
  }, [error]);
  const c = usePalette();
  return (
    <View style={[{ flex: 1, backgroundColor: c.surface }, colorVars(c)]}>
      <Notice
        title="Algo ha fallado"
        body="No hemos podido mostrar esta pantalla. Vuelve a intentarlo."
        action={<Button label="Reintentar" onPress={() => void retry()} />}
      />
    </View>
  );
}
