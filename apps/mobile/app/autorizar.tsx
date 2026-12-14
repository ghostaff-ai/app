import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SignIn } from '@/components/auth/SignIn';
import { Button, ErrorText, Loading } from '@/components/ui';
import { type OutsideRequest, useAuth } from '@/lib/auth/AuthContext';

// A person's own tool (Claude Code…) asking to use Ghostaff as them: Supabase's OAuth server sends the
// browser here with `?authorization_id=` (docs/plans/ongoing/use-from-your-own-tools.md). Signed out, the
// sign-in comes first, on this same screen so the request isn't lost. Then one question: allow it or not.
// Outside the guarded groups (app/_layout.tsx): it must open whether or not there is a session.

export default function Authorize() {
  const { authorization_id: id } = useLocalSearchParams<{ authorization_id?: string }>();
  const { session, outsideRequest, answerOutsideRequest } = useAuth();
  const [request, setRequest] = useState<OutsideRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session || !id) return;
    let current = true;
    outsideRequest(id).then(
      (r) => {
        if (!current) return;
        if (r.kind === 'done') void backToTool(r.redirectUrl);
        setRequest(r);
      },
      () => current && setError('Esta petición ya no vale. Vuelve a conectar Ghostaff desde tu herramienta.'),
    );
    return () => {
      current = false;
    };
  }, [session, id, outsideRequest]);

  if (!id) return <Message title="Falta la petición" body="Abre este enlace desde la herramienta que quiere usar Ghostaff." />;
  if (!session) return <SignIn />;
  if (error && !request) return <Message title="No se puede conectar" body={error} />;
  if (!request) return <Loading />;
  if (request.kind === 'done') return <Message title="Ya está" body="Vuelve a tu herramienta." />;

  const answer = async (allow: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await backToTool(await answerOutsideRequest(id, allow));
    } catch {
      setError('No ha salido. Prueba otra vez.');
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <View className="flex-1 justify-center px-6">
        <Text accessibilityRole="header" className="font-display text-title text-ink">
          {request.client} quiere usar Ghostaff como tú
        </Text>
        <View className="mt-4 gap-2">
          <Text className="text-base text-ink">• Podrá leer las cuentas conectadas de los espacios de los que eres propietario.</Text>
          <Text className="text-base text-ink">• No podrá cambiar ni enviar nada.</Text>
          <Text className="text-base text-muted">• Solo lo permites si la herramienta es tuya y la has abierto tú.</Text>
        </View>
        <View className="mt-8 gap-3">
          <Button label="Permitir" busy={busy} onPress={() => void answer(true)} />
          <Button label="No permitir" variant="secondary" disabled={busy} onPress={() => void answer(false)} />
        </View>
        <ErrorText>{error}</ErrorText>
      </View>
    </SafeAreaView>
  );
}

/** Sends the browser back to the tool, in this same tab on the web (Linking would open a new one). */
async function backToTool(url: string): Promise<void> {
  if (Platform.OS === 'web') globalThis.location.assign(url);
  else await Linking.openURL(url);
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <SafeAreaView className="flex-1 bg-surface">
      <View className="flex-1 justify-center px-6">
        <Text accessibilityRole="header" className="font-display text-title text-ink">{title}</Text>
        <Text className="mt-3 text-base text-muted">{body}</Text>
      </View>
    </SafeAreaView>
  );
}
