import { connectorFor, type Connection, MAIL_PROVIDER_GUIDES, MAIL_REVOKE, mailAddress, type MailProvider, type MailServerLookup } from '@ghostaff/shared';
import { connectMailbox, disconnectMailbox, EngineError, findMailServer } from '@ghostaff/shared/services';
import { router, Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { CheckCircle, Icon, LockSimple, WarningCircle } from '@/components/icons';
import { Button, ErrorText, Field, ListRow, ListSection, Notice } from '@/components/ui';
import { accountErrorMessage } from '@/lib/connections';
import { shortDate } from '@/lib/format';
import { success } from '@/lib/haptics';
import { useConnections, useEngine } from '@/lib/hooks/useConnections';
import { DESKTOP_PAGE, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';

// The organisation's mailboxes (docs/plans/ongoing/mail-from-direccion.md, slice 1): Conexiones › Correo.
// Each one is a connection of the `correo` card, read over IMAP with an address and a password. The form asks
// for the address first; the engine finds its server (or the form asks for it), the screen shows how to get
// a password from that provider, and the engine checks address and password with the server before it
// stores anything. The password goes to the engine's vault and never comes back here. An owner adds a
// mailbox, puts a new password to one the server stopped taking («Revisar»), and removes one.

const SECURE = { autoCapitalize: 'none', autoCorrect: false, autoComplete: 'off', secureTextEntry: true, textContentType: 'password' } as const;
const EMAIL = { autoCapitalize: 'none', autoCorrect: false, autoComplete: 'email', keyboardType: 'email-address', textContentType: 'emailAddress' } as const;

const connector = connectorFor('correo');

/** The engine's own words for a refusal it worded for the person; anything else, the usual messages. */
function mailError(e: unknown): string {
  if (e instanceof EngineError && ['mailbox_refused', 'microsoft', 'server_needed', 'bad_address', 'bad_password', 'bad_server'].includes(e.code)) return e.message;
  return accountErrorMessage(e);
}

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
        <MailboxForm
          key={form.key}
          orgId={active.id}
          initialAddress={form.address}
          initialServer={form.server}
          another={mailboxes.length > 0}
          onConnected={async (address) => {
            setForm((f) => ({ address: '', key: f.key + 1 }));
            setNote(`Conectado. Tus agentes ya pueden leer ${address}.`);
            await reload();
          }}
        />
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

type Step = { at: 'address' } | { at: 'password'; address: string; lookup: MailServerLookup };

function MailboxForm({
  orgId,
  initialAddress,
  initialServer,
  another,
  onConnected,
}: {
  orgId: string;
  initialAddress: string;
  /** A mailbox's own server, for a new password: the form asks for it only if the lookup can't find it. */
  initialServer?: { host: string; port: number };
  another: boolean;
  onConnected: (address: string) => Promise<void>;
}) {
  const engine = useEngine();
  const c = usePalette();
  const [address, setAddress] = useState(initialAddress);
  const [step, setStep] = useState<Step>({ at: 'address' });
  const [password, setPassword] = useState('');
  const [host, setHost] = useState(initialServer?.host ?? '');
  const [port, setPort] = useState(String(initialServer?.port ?? 993));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookUp = async () => {
    const clean = mailAddress(address);
    if (!clean) {
      setError('Esa dirección de correo no es válida.');
      return;
    }
    if (!engine) return;
    setBusy(true);
    setError(null);
    try {
      setStep({ at: 'password', address: clean, lookup: await findMailServer(engine, orgId, clean) });
    } catch (e) {
      setError(mailError(e));
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (step.at !== 'password' || !engine) return;
    const typed = step.lookup.result === 'unknown';
    if (typed && !host.trim()) {
      setError('Escribe el servidor de tu correo.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { address: connected } = await connectMailbox(engine, {
        orgId,
        address: step.address,
        password,
        ...(typed ? { server: { host: host.trim(), port: Number(port) || 993 } } : {}),
      });
      setPassword('');
      success();
      await onConnected(connected);
    } catch (e) {
      // The lookup's answer was not enough after all: ask for the server.
      if (e instanceof EngineError && e.code === 'server_needed') setStep({ ...step, lookup: { result: 'unknown' } });
      setError(mailError(e));
    } finally {
      setBusy(false);
    }
  };

  const provider: MailProvider | null = step.at === 'password' ? (step.lookup.result === 'found' ? step.lookup.server.provider : 'other') : null;
  const guide = provider ? MAIL_PROVIDER_GUIDES[provider] : null;
  const title = initialAddress ? `Nueva contraseña de ${initialAddress}` : another ? 'Añadir otro buzón' : 'Conectar un buzón';

  return (
    <ListSection header={title}>
      <View className="px-4 pb-4">
        <Field
          testID="mail-address"
          label="Dirección"
          placeholder="tu@correo.com"
          value={address}
          editable={step.at === 'address' && !busy}
          onChangeText={setAddress}
          onSubmitEditing={() => void lookUp()}
          returnKeyType="next"
          maxLength={80}
          {...EMAIL}
        />

        {step.at === 'address' ? (
          <View className="mt-5">
            <Button testID="mail-next" label={busy ? 'Buscando…' : 'Seguir'} busy={busy} disabled={busy || !address.trim()} onPress={() => void lookUp()} />
          </View>
        ) : step.lookup.result === 'microsoft' ? (
          <View className="mt-5 gap-3">
            <Text className="text-base leading-[22px] text-ink">
              Microsoft ya no deja entrar con contraseña en Outlook, Hotmail ni Microsoft 365. Conéctalo entrando con tu cuenta, desde su tarjeta.
            </Text>
            <Button label="Ir a Microsoft 365" onPress={() => router.push('/empresa/conexiones/microsoft')} />
            <Button label="Usar otra dirección" variant="secondary" onPress={() => setStep({ at: 'address' })} />
          </View>
        ) : (
          <>
            {guide ? (
              <View className="mt-5">
                <Text className="text-base leading-[22px] text-ink">{guide.steps}</Text>
                {guide.link ? (
                  <View className="mt-3 self-start">
                    <Button label={guide.link.label} variant="secondary" size="small" onPress={() => void openLink(guide.link!.url)} />
                  </View>
                ) : null}
              </View>
            ) : null}
            {step.lookup.result === 'unknown' ? (
              <>
                <Field testID="mail-host" label="Servidor IMAP" hint="Lo da tu proveedor de correo, en su ayuda para configurar el correo en el móvil." placeholder="imap.tudominio.com" value={host} onChangeText={setHost} autoCapitalize="none" autoCorrect={false} />
                <Field testID="mail-port" label="Puerto" value={port} onChangeText={setPort} keyboardType="number-pad" maxLength={5} />
              </>
            ) : step.lookup.result === 'found' ? (
              <Text className="mt-3 text-footnote text-muted">Servidor: {step.lookup.server.host}</Text>
            ) : null}
            <Field testID="mail-password" label="Contraseña" value={password} onChangeText={setPassword} onSubmitEditing={() => void connect()} maxLength={200} {...SECURE} />
            <View className="mt-5 gap-2">
              <Button testID="mail-connect" label={busy ? 'Comprobando…' : 'Conectar'} busy={busy} disabled={busy || !password} onPress={() => void connect()} />
              <Button label="Usar otra dirección" variant="secondary" disabled={busy} onPress={() => setStep({ at: 'address' })} />
            </View>
          </>
        )}
        <ErrorText>{error}</ErrorText>
        <View className="mt-5 flex-row items-start">
          <View className="mt-0.5">
            <Icon icon={LockSimple} size={16} color={c.muted} weight="regular" />
          </View>
          <Text className="ml-2 flex-1 text-footnote text-muted">
            Comprobamos que entra antes de guardar nada. La contraseña se guarda cifrada y nadie puede volver a verla. Tus agentes nunca envían correos: te dejan borradores.
          </Text>
        </View>
      </View>
    </ListSection>
  );
}

const openLink = (url: string) => (Platform.OS === 'web' ? window.open(url, '_blank', 'noopener') : WebBrowser.openBrowserAsync(url));
