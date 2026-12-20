import { type AccountProvider, connectorFor } from '@ghostaff/shared';
import { connectMailSource, disconnectMailSource } from '@ghostaff/shared/services';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { CheckCircle, Icon, LockSimple, WarningCircle } from '@/components/icons';
import { Button, ErrorText, ListRow, ListSection, Notice } from '@/components/ui';
import { success } from '@/lib/haptics';
import { reloadConnections, useConnections, useEngine } from '@/lib/hooks/useConnections';
import { CONNECTED_NOTE, investmentErrorMessage, mailboxesOf, sourceMailbox } from '@/lib/investments';
import { DESKTOP_PAGE, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// A provider read from the mails it sends to a connected mailbox (docs/plans/ongoing/personal-finance.md):
// Conexiones › MyInvestor. It has no sign-in of its own: «Conectar» asks the engine to pick the working mailbox
// with the most mail from the provider's sender, and without a mailbox the way is Correo first. Once connected the
// page names the mailbox it reads, and «Revisar» opens Correo when that mailbox is gone or stopped working.
// MailSourceConnect is the same «Conectar» an agent's card in a chat shows.

const CORREO = '/empresa/conexiones/correo';

/** Connects a provider read from its mails, or sends to Correo when there is no working mailbox to read them from. */
export function MailSourceConnect({ orgId, provider, onConnected }: { orgId: string; provider: AccountProvider; onConnected: () => Promise<void> | void }) {
  const engine = useEngine();
  const { items } = useConnections(orgId);
  const connector = connectorFor(provider);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const working = mailboxesOf(items).filter((m) => m.status === 'ok');

  if (working.length === 0) {
    return (
      <View>
        {connector.before ? <Text className="text-base leading-[22px] text-ink">{connector.before}</Text> : null}
        <View className="mt-3">
          <Button testID="mail-source-correo" label="Conectar tu correo" onPress={() => router.push(CORREO)} />
        </View>
      </View>
    );
  }

  const connect = async () => {
    if (!engine) return;
    setBusy(true);
    setError(null);
    try {
      await connectMailSource(engine, { orgId, provider });
      success();
      await reloadConnections();
      await onConnected();
    } catch (e) {
      setError(investmentErrorMessage(e, connector.name));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Text className="text-base leading-[22px] text-ink">
        {`Buscamos sus correos en ${working.length === 1 ? 'tu buzón' : 'tus buzones'}: ${working.map((m) => m.hint).join(', ')}.`}
      </Text>
      <ErrorText>{error}</ErrorText>
      <View className="mt-3">
        <Button testID="mail-source-connect" label="Conectar" busy={busy} onPress={() => void connect()} />
      </View>
    </View>
  );
}

export default function MailSourcePage({ provider }: { provider: AccountProvider }) {
  const { active } = useActiveOrg();
  const { items, reload } = useConnections(active?.id ?? null);
  const desktop = useIsDesktop();
  const c = usePalette();
  const engine = useEngine();
  const connector = connectorFor(provider);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  if (!active) return <Notice title="No encontramos esta conexión" />;
  const owner = active.role === 'owner';
  const source = items.find((i) => i.kind === 'account' && i.provider === provider) ?? null;
  const mailbox = source ? sourceMailbox(items, source) : null;
  // The mailbox it reads is gone, or stopped working: the mails are not reaching it.
  const toReview = !!source && (!mailbox || mailbox.status === 'failing' || source.status === 'failing');

  const remove = async () => {
    if (!engine) return;
    setRemoving(true);
    setNote(null);
    try {
      await disconnectMailSource(engine, active.id, provider);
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
        <Text className="mt-1 text-center text-base text-muted">{`${connector.name} se lee de sus correos de operaciones`}</Text>
      </View>

      {source ? (
        <ListSection header="Lo lee de">
          <ListRow
            key="mailbox"
            testID="mail-source-mailbox"
            leading={<Icon icon={toReview ? WarningCircle : CheckCircle} color={toReview ? c.no : c.ink} />}
            title={mailbox?.hint ?? 'Un buzón que ya no está conectado'}
            subtitle={toReview ? 'No nos llegan sus correos' : 'Conectado'}
            trailing={
              toReview ? (
                owner ? (
                  <Button testID="mail-source-review" label="Revisar" size="small" onPress={() => router.push(CORREO)} />
                ) : (
                  <Text className="text-footnote font-medium text-no">Revisar</Text>
                )
              ) : undefined
            }
          />
          {owner && confirm ? (
            <View key="confirm" className="px-4 py-3.5" testID="mail-source-remove-confirm">
              <Text className="text-base leading-[22px] text-ink">
                {`Tus agentes dejarán de ver lo que sacamos de sus correos. El buzón sigue conectado; para volver a ver ${connector.name} tendrás que conectarlo otra vez.`}
              </Text>
              <View className="mt-3 flex-row gap-2">
                <Button label="Quitar" variant="danger" size="small" busy={removing} onPress={() => void remove()} />
                <Button label="Cancelar" variant="secondary" size="small" disabled={removing} onPress={() => setConfirm(false)} />
              </View>
            </View>
          ) : owner ? (
            <ListRow key="remove" testID="mail-source-remove" title={`Quitar ${connector.name}`} tone="danger" onPress={() => setConfirm(true)} />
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
          Solo leemos los correos que manda {connector.name}. Ningún agente lo ve hasta que se lo das, y lo quitas cuando quieras.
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
        <Text className="mt-6 px-1 text-footnote text-muted">{`Solo quien es propietario de la empresa puede conectar ${connector.name} o quitarlo.`}</Text>
      ) : !source ? (
        <ListSection header="Conectar">
          <View className="p-4">
            <MailSourceConnect orgId={active.id} provider={provider} onConnected={() => setNote({ text: CONNECTED_NOTE, ok: true })} />
          </View>
        </ListSection>
      ) : null}
    </KeyboardScroll>
  );
}
