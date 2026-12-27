import { type ReactNode, useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button, Notice } from '@/components/ui';
import { appTouched, followUpdates } from '@/lib/appUpdates';

// Keeps everyone on the latest version (lib/appUpdates.ts). A build that no longer gets updates is covered by a page
// with one way on: installing the new one. Over the screens rather than instead of them, so nothing under it is lost.
export function UpdateGate({ children }: { children: ReactNode }) {
  const [link, setLink] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => followUpdates(setLink), []);
  return (
    <View
      style={{ flex: 1 }}
      // Only listens: the touch goes on to whatever it was for.
      onStartShouldSetResponderCapture={() => {
        appTouched();
        return false;
      }}
    >
      <View style={{ flex: 1 }} importantForAccessibility={link ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={!!link}>
        {children}
      </View>
      {link ? (
        <View testID="old-build" style={StyleSheet.absoluteFill} className="bg-surface" accessibilityViewIsModal>
          <Notice
            title="Hay una versión nueva"
            body={failed ? 'No hemos podido abrir la descarga. Vuelve a intentarlo.' : 'La que tienes se ha quedado antigua y ya no se actualiza sola. Instala la nueva encima: no pierdes nada.'}
            action={
              <Button
                label="Instalar"
                onPress={() => {
                  setFailed(false);
                  Linking.openURL(link).catch(() => setFailed(true));
                }}
              />
            }
          />
        </View>
      ) : null}
    </View>
  );
}
