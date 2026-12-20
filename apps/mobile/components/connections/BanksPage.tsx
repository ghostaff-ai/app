import { type Connection, connectorFor } from '@ghostaff/shared';
import { disconnectBank } from '@ghostaff/shared/services';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BankPicker } from '@/components/connections/BankPicker';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { CheckCircle, Icon, LockSimple, WarningCircle } from '@/components/icons';
import { Button, ListRow, ListSection, Notice } from '@/components/ui';
import { bankAccountLabels, bankErrorMessage, bankExpiry, bankResultMessage } from '@/lib/banks';
import { accountErrorMessage } from '@/lib/connections';
import { useBankConnect } from '@/lib/hooks/useBankConnect';
import { useConnections, useEngine } from '@/lib/hooks/useConnections';
import { DESKTOP_PAGE, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// The organisation's banks (docs/plans/ongoing/personal-finance.md): Conexiones › Banco. Each one is a connection of
// the `banco` card, read over PSD2 through Enable Banking: its name, its accounts by their labels, and when the
// permission the bank gave ends («Caduca el …»; the engine also warns the owner by push, which opens this page). An
// owner connects a bank by picking it (BankPicker, the same picker an agent's card in a chat opens) and signing in
// there, renews one or fixes one that stopped answering («Revisar») with the same sign-in, and removes one.

const connector = connectorFor('banco');
/** Where a bank's sign-in comes back to: this page. */
const RETURN_PATH = '/empresa/conexiones/banco';

type Note = { text: string; ok: boolean };

export default function BanksPage() {
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const { items, reload } = useConnections(orgId);
  const desktop = useIsDesktop();
  const c = usePalette();
  const { connect, busy } = useBankConnect(orgId);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  if (!active) return <Notice title="No encontramos esta conexión" />;
  const owner = active.role === 'owner';
  const banks = items.filter((i) => i.kind === 'account' && i.provider === connector.id);

  /** Signs in at `bank`: a new one from the picker, or one of the list renewed. */
  const start = async (bank: string) => {
    setNote(null);
    try {
      const result = await connect(bank, RETURN_PATH);
      if (!result) return; // they closed the bank's page
      const said = bankResultMessage(result);
      setNote(said);
      if (said.ok) setPicking(false);
    } catch (e) {
      setNote({ text: bankErrorMessage(e), ok: false });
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
        <Text className="mt-1 text-center text-base text-muted">Conecta tus bancos. Solo leer: nunca mueven dinero.</Text>
      </View>

      {banks.map((b) => (
        <BankSection key={b.id} orgId={active.id} bank={b} owner={owner} busy={busy} onRenew={() => void start(b.hint)} onRemoved={reload} />
      ))}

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
          Entras en tu banco y lo confirmas allí; nunca vemos tu contraseña. Ningún agente lo ve hasta que se lo das, y lo quitas cuando quieras.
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
        <Text className="mt-6 px-1 text-footnote text-muted">Solo quien es propietario de la empresa puede conectar un banco o quitarlo.</Text>
      ) : picking ? (
        <ListSection header="Elige tu banco" footer={connector.before}>
          <View className="p-4">
            <BankPicker orgId={active.id} busy={busy} onPick={(bank) => void start(bank)} />
          </View>
        </ListSection>
      ) : (
        <View className="mt-6">
          <Button
            testID="bank-add"
            label={banks.length > 0 ? 'Conectar otro banco' : 'Conectar un banco'}
            disabled={!!busy}
            onPress={() => {
              setNote(null);
              setPicking(true);
            }}
          />
          {connector.before ? <Text className="mt-3 px-1 text-footnote text-muted">{connector.before}</Text> : null}
        </View>
      )}
    </KeyboardScroll>
  );
}

/** One bank: its accounts, its permission's end, and for an owner renewing it («Revisar» once it stopped) or taking it away. */
function BankSection({
  orgId,
  bank,
  owner,
  busy,
  onRenew,
  onRemoved,
}: {
  orgId: string;
  bank: Connection;
  owner: boolean;
  busy: string | null;
  onRenew: () => void;
  onRemoved: () => Promise<void>;
}) {
  const c = usePalette();
  const engine = useEngine();
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const failing = bank.status === 'failing';

  const remove = async () => {
    if (!engine) return;
    setRemoving(true);
    setError(null);
    try {
      await disconnectBank(engine, orgId, bank.id);
      await onRemoved();
    } catch (e) {
      setError(accountErrorMessage(e));
      setRemoving(false);
    }
  };

  return (
    <ListSection header={bank.hint} footer={error ?? undefined}>
      {bankAccountLabels(bank).map((label, i) => (
        <ListRow key={`${i}-${label}`} title={label} />
      ))}
      <ListRow
        key="status"
        testID={`bank-${bank.id}`}
        leading={<Icon icon={failing ? WarningCircle : CheckCircle} color={failing ? c.no : c.ink} />}
        title={failing ? 'Ya no nos da acceso' : 'Conectado'}
        subtitle={bankExpiry(bank.settings.validUntil)}
        trailing={
          owner ? (
            <Button
              testID={`bank-renew-${bank.id}`}
              label={failing ? 'Revisar' : 'Renovar'}
              variant={failing ? 'primary' : 'secondary'}
              size="small"
              busy={busy === bank.hint}
              disabled={!!busy}
              onPress={onRenew}
            />
          ) : failing ? (
            <Text className="text-footnote font-medium text-no">Revisar</Text>
          ) : undefined
        }
      />
      {owner && confirm ? (
        <View key="confirm" className="px-4 py-3.5" testID={`bank-remove-confirm-${bank.id}`}>
          <Text className="text-base leading-[22px] text-ink">
            Tus agentes dejarán de ver sus saldos y movimientos. Para volver a verlos tendrás que conectarlo otra vez.
          </Text>
          <View className="mt-3 flex-row gap-2">
            <Button label="Quitar" variant="danger" size="small" busy={removing} onPress={() => void remove()} />
            <Button label="Cancelar" variant="secondary" size="small" disabled={removing} onPress={() => setConfirm(false)} />
          </View>
        </View>
      ) : owner ? (
        <ListRow key="remove" testID={`bank-remove-${bank.id}`} title="Quitar este banco" tone="danger" onPress={() => setConfirm(true)} />
      ) : null}
    </ListSection>
  );
}
