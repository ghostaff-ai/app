import { connectorFor, type Connection, MAIL_REVOKE } from '@ghostaff/shared';
import { disconnectMailbox } from '@ghostaff/shared/services';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { MailboxForm, mailError } from '@/components/connections/MailboxForm';
import { CheckCircle, Icon, WarningCircle } from '@/components/icons';
import { ListRow, ListSection, Notice } from '@/components/ui';
import { shortDate } from '@/lib/format';
import { useConnections, useEngine } from '@/lib/hooks/useConnections';
import { DESKTOP_PAGE, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';

// The organisation's mailboxes (docs/plans/ongoing/mail-from-direccion.md, slice 1): Conexiones › Correo.
// Each one is a connection of the `correo` card, read over IMAP with an address and a password (MailboxForm,
// the same form an agent's card in the chat opens). An owner adds a mailbox, puts a new password to one the
// server stopped taking («Revisar»), and removes one.

const connector = connectorFor('correo');

export default function MailboxesPage() {
  const { active } = useActiveOrg();
  const { items, reload } = useConnections(active?.id ?? null);
  const desktop = useIsDesktop();
  const [chosen, setChosen] = useState<string | null>(null);
  // The form starts again (a new key) after each mailbox, or with an address for a new password.
  const [form, setForm] = useState<{ address: string; server?: { host: string; port: number }; key: number }>({ address: '', key: 0 });
  const [note, setNote] = useState<string | null>(null);
  if (!active) return <Notice title="No encontramos esta conexión" />;
  const owner = active.role === 'owner';
  const mailboxes = items.filter((i) => i.kind === 'account' && i.provider === connector.id);
  const selected = mailboxes.find((m) => m.id === chosen) ?? null;

  return (
    <ScrollView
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
        <Text className="mt-1 text-center text-base text-muted">Gmail, iCloud, Yahoo o el de tu dominio</Text>
      </View>

      {mailboxes.length ? (
        <ListSection header={mailboxes.length === 1 ? 'Buzón' : 'Buzones'} footer={note ?? undefined}>
          {mailboxes.map((m) => (
            <MailboxRow key={m.id} mailbox={m} selected={m.id === chosen} onPress={owner ? () => setChosen(m.id === chosen ? null : m.id) : undefined} />
          ))}
        </ListSection>
      ) : null}

      {owner && selected ? (
        <SelectedMailbox
          orgId={active.id}
          mailbox={selected}
          onNewPassword={() => {
            setChosen(null);
            const { host, port } = selected.settings;
            setForm((f) => ({ address: selected.hint, server: host && port ? { host, port } : undefined, key: f.key + 1 }));
          }}
          onRemoved={async () => {
            setChosen(null);
            await reload();
          }}
        />
      ) : null}

      <ListSection header="Qué podrán hacer tus agentes">
        <View className="px-4 py-3.5">
          <Text className="text-base leading-[22px] text-ink">{connector.reach}</Text>
        </View>
      </ListSection>

      {owner ? (
        <ListSection header={form.address ? `Nueva contraseña de ${form.address}` : mailboxes.length > 0 ? 'Añadir otro buzón' : 'Conectar un buzón'}>
          <View className="px-4 pb-4">
            <MailboxForm
              key={form.key}
              orgId={active.id}
              initialAddress={form.address}
              initialServer={form.server}
              onConnected={async (address) => {
                setForm((f) => ({ address: '', key: f.key + 1 }));
                setNote(`Conectado. Tus agentes ya pueden leer ${address}.`);
                await reload();
              }}
            />
          </View>
        </ListSection>
      ) : (
        <Text className="mt-6 px-1 text-footnote text-muted">Solo quien es propietario de la empresa puede conectar un buzón o quitarlo.</Text>
      )}
    </ScrollView>
  );
}

function MailboxRow({ mailbox, selected, onPress }: { mailbox: Connection; selected: boolean; onPress?: () => void }) {
  const c = usePalette();
  const failing = mailbox.status === 'failing';
  return (
    <ListRow
      testID={`mailbox-${mailbox.hint}`}
      leading={<Icon icon={failing ? WarningCircle : CheckCircle} color={failing ? c.no : c.ink} />}
      title={mailbox.hint}
      subtitle={failing ? 'Ya no acepta la contraseña: vuelve a ponerla.' : `La conectó ${mailbox.connectedByName}, ${shortDate(mailbox.updatedAt)}`}
      trailing={failing ? <Text className="text-footnote font-medium text-no">Revisar</Text> : undefined}
      checked={onPress ? selected : undefined}
      onPress={onPress}
    />
  );
}

/** What an owner can do with one mailbox: a new password, or take it away. */
function SelectedMailbox({ orgId, mailbox, onNewPassword, onRemoved }: { orgId: string; mailbox: Connection; onNewPassword: () => void; onRemoved: () => Promise<void> }) {
  const engine = useEngine();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revoke = mailbox.settings.provider ? MAIL_REVOKE[mailbox.settings.provider] : undefined;
  const remove = async () => {
    if (!engine) return;
    setBusy(true);
    setError(null);
    try {
      await disconnectMailbox(engine, orgId, mailbox.id);
      await onRemoved();
    } catch (e) {
      setError(mailError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ListSection header={mailbox.hint} footer={error ?? (revoke ? `Quitarlo aquí borra la contraseña de Ghostaff. ${revoke}` : undefined)}>
      <ListRow testID="mailbox-new-password" title="Volver a poner la contraseña" chevron onPress={onNewPassword} />
      <ListRow testID="mailbox-remove" title={busy ? 'Quitando…' : 'Quitar este buzón'} tone="danger" onPress={busy ? undefined : () => void remove()} />
    </ListSection>
  );
}
