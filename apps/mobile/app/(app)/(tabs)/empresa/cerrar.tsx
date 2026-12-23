import { describeError } from '@ghostaff/shared';
import { closeOrganization, isItsName } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ExportRow } from '@/components/ExportRow';
import { Brain, UsersThree } from '@/components/icons';
import { KeyboardScroll } from '@/components/KeyboardScroll';
import { Button, ErrorText, Field, ListRow, ListSection, Notice, RowIcon, ScreenTitle } from '@/components/ui';
import { dayIfClosedNow, longDay } from '@/lib/accountClosing';
import { refreshClosingSpaces } from '@/lib/closingSpaces';
import { exportsReady } from '@/lib/env';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { useTabStackScreenTop } from '@/lib/tabs';

// «Cerrar {empresa}», from «Nombre y logo» (leave-and-export.md): what happens now and on the day, taking
// everything away first if they want, and its name typed before the red button.

export default function CerrarEmpresa() {
  const { active, enter } = useActiveOrg();
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!active) return null;
  if (active.kind !== 'company' || active.role !== 'owner') return <Notice title="Solo quien es propietario la cierra" />;

  const close = async () => {
    setBusy(true);
    setError(null);
    try {
      await closeOrganization(supabase, active.id, typed);
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
      return;
    }
    // Closed: what comes next only moves on, to its day and the way back.
    await refreshClosingSpaces().catch(() => undefined);
    await enter().catch(() => undefined);
    router.replace(`/espacio-cerrado?id=${active.id}`);
  };

  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 64,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <ScreenTitle subtitle={`Se borra del todo el ${longDay(dayIfClosedNow())}. Hasta ese día puede recuperarla cualquiera de sus propietarios.`}>{`Cerrar ${active.name}`}</ScreenTitle>
      <ListSection header="Qué pasa">
        <ListRow leading={<RowIcon icon={UsersThree} />} title="Desde ahora" subtitle="No entra nadie y sus agentes dejan de trabajar" />
        <ListRow leading={<RowIcon icon={Brain} />} title="Ese día" subtitle="Se borran los chats, los archivos, la memoria y las cuentas conectadas" />
      </ListSection>
      {exportsReady ? (
        <ListSection header="Antes, si quieres">
          <ExportRow orgId={active.id} />
        </ListSection>
      ) : null}
      <View className="mt-2">
        <Field
          testID="close-org-name"
          label={`Escribe «${active.name}» para cerrarla`}
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          maxLength={120}
        />
      </View>
      <View className="mt-5">
        <Button testID="close-org-confirm" label={`Cerrar ${active.name}`} variant="danger" disabled={!isItsName(typed, active.name)} busy={busy} onPress={() => void close()} />
        <ErrorText>{error}</ErrorText>
      </View>
    </KeyboardScroll>
  );
}
