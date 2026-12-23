import { connectorFor, type Connection, MAIL_REVOKE } from '@ghostaff/shared';
import { disconnectMailbox } from '@ghostaff/shared/services';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { MailboxForm, mailError } from '@/components/connections/MailboxForm';
import { CheckCircle, Icon, WarningCircle } from '@/components/icons';
import { ListRow, ListSection, Notice } from '@/components/ui';
import { mailService } from '@/lib/connections';
import { shortDate } from '@/lib/format';
import { useConnections, useEngine } from '@/lib/hooks/useConnections';
import { DESKTOP_PAGE, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// The organisation's mailboxes (docs/plans/ongoing/mail-from-direccion.md, slice 1): Conexiones › Correo.
// Each one is a connection of the `correo` card, read over IMAP with an address and a password (MailboxForm,
// the same form an agent's card in the chat opens). An owner adds a mailbox, puts a new password to one the
// server stopped taking («Revisar»), and removes one. Opened with a mailbox's `id` (from its row in Empresa ›
// Herramientas), it is that one mailbox's own page instead (MailboxPage).

const connector = connectorFor('correo');

export default function MailboxesPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id ? <MailboxPage id={id} /> : <AllMailboxes />;
}

/** One mailbox: its address and service on top, how it stands, what the agents do with it, and an owner's two actions. */
function MailboxPage({ id }: { id: string }) {
  const { active } = useActiveOrg();
  const { items, loaded, error, reload } = useConnections(active?.id ?? null);
  const desktop = useIsDesktop();
  const c = usePalette();
  const [form, setForm] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!active) return <Notice title="No encontramos esta conexión" />;
  const mailbox = items.find((i) => i.id === id && i.kind === 'account' && i.provider === connector.id) ?? null;
  if (!mailbox) {
    if (error) return <Notice title="No hemos podido leer tus buzones" body={error} />;
    return loaded ? <Notice title="Este buzón ya no está conectado" /> : null;
  }
  const owner = active.role === 'owner';
  const failing = mailbox.status === 'failing';
  const service = mailService(mailbox.settings.provider);
  const { host, port } = mailbox.settings;

  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerClassName="px-5 pb-16"
      contentContainerStyle={desktop ? DESKTOP_PAGE : undefined}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ title: service.name }} />
      <View className="items-center pt-6">
        <ConnectorLogo id={service.logo} name={service.name} size={72} />
        <Text accessibilityRole="header" className="mt-4 text-center font-display text-title2 text-ink">
          {mailbox.hint}
        </Text>
        <Text className="mt-1 text-center text-base text-muted">{service.name}</Text>
      </View>

      <ListSection header="Cuenta" footer={note ?? undefined}>
        <ListRow
          testID="mailbox-status"
          leading={<Icon icon={failing ? WarningCircle : CheckCircle} color={failing ? c.no : c.ink} />}
          title={failing ? 'Ya no acepta la contraseña' : 'Conectado'}
          subtitle={failing ? 'Vuelve a ponerla para que tus agentes sigan leyéndolo.' : undefined}
          trailing={failing ? <Text className="text-footnote font-medium text-no">Revisar</Text> : undefined}
        />
        <ListRow title="Lo conectó" value={`${mailbox.connectedByName}, ${shortDate(mailbox.updatedAt)}`} />
      </ListSection>

      <ListSection header="Qué podrán hacer tus agentes">
        <View className="px-4 py-3.5">
          <Text className="text-base leading-[22px] text-ink">{connector.reach}</Text>
        </View>
      </ListSection>

      {owner && form !== null ? (
        <ListSection header="Nueva contraseña">
          <View className="px-4 pb-4">
            <MailboxForm
              key={form}
              orgId={active.id}
              initialAddress={mailbox.hint}
              initialServer={host && port ? { host, port } : undefined}
              onConnected={async () => {
                setForm(null);
                setNote('Contraseña cambiada. Tus agentes siguen leyéndolo.');
                await reload();
              }}
            />
          </View>
        </ListSection>
      ) : null}
      {owner && form === null ? (
        <SelectedMailbox
          orgId={active.id}
          mailbox={mailbox}
          titled={false}
          onNewPassword={() => {
            setNote(null);
            setForm((f) => (f ?? 0) + 1);
          }}
          onRemoved={async () => {
            await reload();
            if (router.canGoBack()) router.back();
            else router.replace('/empresa');
          }}
        />
      ) : null}
      {!owner ? <Text className="mt-6 px-1 text-footnote text-muted">Solo quien es propietario de la empresa puede cambiar su contraseña o quitarlo.</Text> : null}
    </KeyboardScroll>
  );
}

/** Every mailbox, and connecting another: where a card in a chat or Añadir sends you. */
function AllMailboxes() {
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
        <Text className="mt-1 text-center text-base text-muted">Gmail, iCloud, Yahoo o el de tu dominio</Text>
      </View>

      {mailboxes.length ? (
        <ListSection header={mailboxes.length === 1 ? 'Buzón' : 'Buzones'} choice={owner ? 'Buzón' : undefined} footer={note ?? undefined}>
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

      {mailboxes.length === 0 ? (
        <ListSection header="Qué podrán hacer tus agentes">
          <View className="px-4 py-3.5">
            <Text className="text-base leading-[22px] text-ink">{connector.reach}</Text>
          </View>
        </ListSection>
      ) : null}

      {owner ? (
        <ListSection header={form.address ? `Nueva contraseña de ${form.address}` : mailboxes.length > 0 ? 'Añadir otro buzón' : 'Conectar un buzón'}>
          <View className="px-4 pb-4">
            <MailboxForm
              key={form.key}
              orgId={active.id}
              initialAddress={form.address}
              initialServer={form.server}
              onConnected={async () => {
                setForm((f) => ({ address: '', key: f.key + 1 }));
                setNote(null);
                await reload();
              }}
            />
          </View>
        </ListSection>
      ) : (
        <Text className="mt-6 px-1 text-footnote text-muted">Solo quien es propietario de la empresa puede conectar un buzón o quitarlo.</Text>
      )}
    </KeyboardScroll>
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
function SelectedMailbox({
  orgId,
  mailbox,
  titled = true,
  onNewPassword,
  onRemoved,
}: {
  orgId: string;
  mailbox: Connection;
  /** Its address over the actions, among the others; its own page already has it on top. */
  titled?: boolean;
  onNewPassword: () => void;
  onRemoved: () => Promise<void>;
}) {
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
    <ListSection header={titled ? mailbox.hint : undefined} footer={error ?? (revoke ? `Quitarlo aquí borra la contraseña de Ghostaff. ${revoke}` : undefined)}>
      <ListRow testID="mailbox-new-password" title="Volver a poner la contraseña" chevron onPress={onNewPassword} />
      <ListRow testID="mailbox-remove" title={busy ? 'Quitando…' : 'Quitar este buzón'} tone="danger" onPress={busy ? undefined : () => void remove()} />
    </ListSection>
  );
}
