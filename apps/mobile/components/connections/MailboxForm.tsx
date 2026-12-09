import { MAIL_PROVIDER_GUIDES, mailAddress, type MailProvider, type MailServerLookup } from '@ghostaff/shared';
import { connectMailbox, EngineError, findMailServer } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Icon, LockSimple } from '@/components/icons';
import { Button, ErrorText, Field } from '@/components/ui';
import { accountErrorMessage } from '@/lib/connections';
import { success } from '@/lib/haptics';
import { useEngine } from '@/lib/hooks/useConnections';
import { usePalette } from '@/lib/theme';

// Connecting one mailbox (docs/plans/ongoing/mail-from-direccion.md): Conexiones › Correo, and the card an agent
// shows in the chat when it asks for mail. The form asks for the address first; the engine finds its server (or
// the form asks for it), the form shows how to get a password from that provider, with its page, and the engine
// checks address and password with the server before it stores anything. The password goes to the engine's
// vault and never comes back here.

const SECURE = {
  autoCapitalize: 'none',
  autoCorrect: false,
  autoComplete: 'off',
  secureTextEntry: true,
  textContentType: 'password',
} as const;
const EMAIL = {
  autoCapitalize: 'none',
  autoCorrect: false,
  autoComplete: 'email',
  keyboardType: 'email-address',
  textContentType: 'emailAddress',
} as const;

/** The engine's own words for a refusal it worded for the person; anything else, the usual messages. */
export function mailError(e: unknown): string {
  if (e instanceof EngineError && ['mailbox_refused', 'microsoft', 'server_needed', 'bad_address', 'bad_password', 'bad_server'].includes(e.code))
    return e.message;
  return accountErrorMessage(e);
}

type Step = { at: 'address' } | { at: 'password'; address: string; lookup: MailServerLookup };

export function MailboxForm({
  orgId,
  initialAddress,
  initialServer,
  initialPassword,
  onConnected,
}: {
  orgId: string;
  initialAddress: string;
  /** A mailbox's own server, for a new password: the form asks for it only if the lookup can't find it. */
  initialServer?: { host: string; port: number };
  /** A password the person pasted in the chat, taken out of it and handed to this form. */
  initialPassword?: string;
  onConnected: (address: string) => Promise<void>;
}) {
  const engine = useEngine();
  const c = usePalette();
  const [address, setAddress] = useState(initialAddress);
  const [step, setStep] = useState<Step>({ at: 'address' });
  const [password, setPassword] = useState(initialPassword ?? '');
  const [host, setHost] = useState(initialServer?.host ?? '');
  const [port, setPort] = useState(String(initialServer?.port ?? 993));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A password pasted in the chat while the form is open lands in its field.
  useEffect(() => {
    if (initialPassword) setPassword(initialPassword);
  }, [initialPassword]);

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
  return (
    <View>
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
              <Field
                testID="mail-host"
                label="Servidor IMAP"
                hint="Lo da tu proveedor de correo, en su ayuda para configurar el correo en el móvil."
                placeholder="imap.tudominio.com"
                value={host}
                onChangeText={setHost}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Field testID="mail-port" label="Puerto" value={port} onChangeText={setPort} keyboardType="number-pad" maxLength={5} />
            </>
          ) : step.lookup.result === 'found' ? (
            <Text className="mt-3 text-footnote text-muted">Servidor: {step.lookup.server.host}</Text>
          ) : null}
          <Field
            testID="mail-password"
            label="Contraseña"
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={() => void connect()}
            maxLength={200}
            {...SECURE}
          />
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
          Comprobamos que entra antes de guardar nada. La contraseña se guarda cifrada y nadie puede volver a verla. Tus agentes nunca envían correos: te dejan
          borradores.
        </Text>
      </View>
    </View>
  );
}

const openLink = (url: string) => (Platform.OS === 'web' ? window.open(url, '_blank', 'noopener') : WebBrowser.openBrowserAsync(url));
