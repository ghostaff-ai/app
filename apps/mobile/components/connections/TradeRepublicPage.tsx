import { connectorFor } from '@ghostaff/shared';
import { disconnectLogin } from '@ghostaff/shared/services';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { TradeRepublicForm } from '@/components/connections/TradeRepublicForm';
import { CheckCircle, Icon, LockSimple, WarningCircle } from '@/components/icons';
import { Button, ListRow, ListSection, Notice } from '@/components/ui';
import { useConnections, useEngine } from '@/lib/hooks/useConnections';
import { CONNECTED_NOTE, investmentErrorMessage } from '@/lib/investments';
import { DESKTOP_PAGE, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// Conexiones › Trade Republic (docs/plans/ongoing/personal-finance.md): the broker, signed in with the owner's phone
// and PIN (TradeRepublicForm, the same form an agent's card in a chat opens). Connected, it says so and can be taken
// away. When Trade Republic wants the access approved again (the connection is failing, and the engine's push opens
// this page), «Volver a conectar» signs in again with what the engine keeps: the owner only approves it in the app.

const connector = connectorFor('traderepublic');

export default function TradeRepublicPage() {
  const { active } = useActiveOrg();
  const { items, reload } = useConnections(active?.id ?? null);
  const desktop = useIsDesktop();
  const c = usePalette();
  const engine = useEngine();
  const [relogin, setRelogin] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  if (!active) return <Notice title="No encontramos esta conexión" />;
  const owner = active.role === 'owner';
  const broker = items.find((i) => i.kind === 'account' && i.provider === connector.id) ?? null;
  const failing = broker?.status === 'failing';

  const connected = async () => {
    setRelogin(false);
    setNote({ text: CONNECTED_NOTE, ok: true });
    await reload();
  };

  const remove = async () => {
    if (!engine) return;
    setRemoving(true);
    setNote(null);
    try {
      await disconnectLogin(engine, active.id, connector.id);
      setConfirm(false);
      await reload();
    } catch (e) {
      setNote({ text: investmentErrorMessage(e, connector.name), ok: false });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerClassName="px-5 pb-16"
      contentContainerStyle={desktop ? DESKTOP_PAGE : undefined}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ title: connector.name }} />
      <View className="items-center pt-6">
        <ConnectorLogo id={connector.id} name={connector.name} size={72} />
        <Text accessibilityRole="header" className="mt-4 text-center font-display text-title2 text-ink">
          {connector.name}
        </Text>
        <Text className="mt-1 text-center text-base text-muted">Tu cartera. Solo leer: nunca compran ni venden.</Text>
      </View>

      {broker ? (
        <ListSection header="Cuenta">
          <ListRow
            key="status"
            testID="traderepublic-status"
            leading={<Icon icon={failing ? WarningCircle : CheckCircle} color={failing ? c.no : c.ink} />}
            title={failing ? 'Trade Republic pide aprobar el acceso otra vez.' : 'Conectado'}
            trailing={
              owner && failing && !relogin ? (
                <Button testID="traderepublic-relogin" label="Volver a conectar" size="small" onPress={() => setRelogin(true)} />
              ) : !owner && failing ? (
                <Text className="text-footnote font-medium text-no">Revisar</Text>
              ) : undefined
            }
          />
          {owner && relogin ? (
            <View key="relogin" className="px-4 py-3.5">
              <TradeRepublicForm orgId={active.id} relogin onConnected={connected} />
            </View>
          ) : null}
          {owner && confirm ? (
            <View key="confirm" className="px-4 py-3.5" testID="traderepublic-remove-confirm">
              <Text className="text-base leading-[22px] text-ink">
                Tus agentes dejarán de ver tu cartera y tus movimientos. Para volver a verlos tendrás que conectarlo otra vez.
              </Text>
              <View className="mt-3 flex-row gap-2">
                <Button label="Quitar" variant="danger" size="small" busy={removing} onPress={() => void remove()} />
                <Button label="Cancelar" variant="secondary" size="small" disabled={removing} onPress={() => setConfirm(false)} />
              </View>
            </View>
          ) : owner ? (
            <ListRow key="remove" testID="traderepublic-remove" title={`Quitar ${connector.name}`} tone="danger" onPress={() => setConfirm(true)} />
          ) : null}
        </ListSection>
      ) : null}

      <ListSection header="Qué podrán hacer tus agentes">
        <View className="px-4 py-3.5">
          <Text className="text-base leading-[22px] text-ink">{connector.reach}</Text>
        </View>
      </ListSection>

      <View className="mt-5 flex-row items-start px-1">
        <View className="mt-0.5">
          <Icon icon={LockSimple} size={16} color={c.muted} weight="regular" />
        </View>
        <Text className="ml-2 flex-1 text-footnote text-muted">
          Tu teléfono y tu PIN se guardan cifrados y nadie puede volver a verlos. Ningún agente ve tu cartera hasta que se la das, y la quitas cuando quieras.
        </Text>
      </View>

      {note ? (
        <View className="mt-5 flex-row items-start rounded-2xl bg-card px-4 py-3.5">
          <Icon icon={note.ok ? CheckCircle : WarningCircle} color={note.ok ? c.ink : c.no} size={20} />
          <Text accessibilityLiveRegion="polite" className={`ml-2.5 flex-1 text-base ${note.ok ? 'text-ink' : 'text-no'}`}>
            {note.text}
          </Text>
        </View>
      ) : null}

      {!owner ? (
        <Text className="mt-6 px-1 text-footnote text-muted">Solo quien es propietario de la empresa puede conectar Trade Republic o quitarlo.</Text>
      ) : !broker ? (
        <ListSection header="Conectar" footer={connector.before}>
          <View className="p-4">
            <TradeRepublicForm orgId={active.id} onConnected={connected} />
          </View>
        </ListSection>
      ) : null}
    </KeyboardScroll>
  );
}
