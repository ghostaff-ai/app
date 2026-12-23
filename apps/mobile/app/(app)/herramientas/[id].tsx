import { describeError, secretLabelFromName } from '@ghostaff/shared';
import type { Agent, AgentGoogleAccess } from '@ghostaff/shared';
import { ACCOUNT_PROVIDERS, connectorFor, grantedByDefault, type AccountProvider } from '@ghostaff/shared';
import { getAgent, getCloudAccount, setAgentAccounts, setAgentGoogle, setAgentKeys } from '@ghostaff/shared/services';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Switch, Text } from 'react-native';
import { ConnectorLogo, KeyLogo } from '@/components/connections/ConnectorLogo';
import { Icon, Plus } from '@/components/icons';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { useConnections, useEngine } from '@/lib/hooks/useConnections';
import { useOrgSecrets } from '@/lib/hooks/useOrgSecrets';
import { supabase } from '@/lib/supabase';
import { usePalette } from '@/lib/theme';

// What one agent works with (agent-settings.md). Owners only.
// - Cuentas: which of the organisation's connected accounts it may use. Every
//   account is on until an owner turns one off; with all on again, the agent
//   also gets the ones connected later.
// - Claves, for an agent on our runner: which of the organisation's keys it gets
//   as variables on its next run (secrets-from-the-app.md, slice 2).
// - Google Cloud, for an agent on our runner: none, the company's account, or one of
//   its own, whose address the owner gives permissions to (architecture.md). Folded:
//   few organisations have one.
// The main agent can propose the same changes in a conversation, through the
// same set_agent_accounts, set_agent_keys and set_agent_google.

const GOOGLE_CHOICES: { access: AgentGoogleAccess; title: string; subtitle: string }[] = [
  { access: 'off', title: 'No lo usa', subtitle: 'Sus ejecuciones no llegan a Google Cloud' },
  { access: 'shared', title: 'La cuenta de la empresa', subtitle: 'Con todos los permisos que le hayáis dado' },
  { access: 'own', title: 'Una cuenta solo suya', subtitle: 'Para datos que los demás agentes no deben leer' },
];

export default function Herramientas() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const { items, loading } = useConnections(agent?.orgId ?? null);
  // Only an agent on our runner gets keys (decision 3: runner agents first); the main agent always runs there.
  const onRunner = !!agent && (agent.runner === 'ghostaff' || agent.isMain);
  const secrets = useOrgSecrets(onRunner ? agent.orgId : null);
  // The keys chosen while saving: the database names each new one's variable, so the agent is read again after.
  const [keysChoice, setKeysChoice] = useState<string[] | null>(null);
  const keysSave = useRef(0);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  // Its own account's address, made by the engine the first time an owner sees it.
  const [googleAccount, setGoogleAccount] = useState<string | null>(null);
  const engine = useEngine();
  // Asked only once the choice is saved: the engine makes no account for an agent that isn't set to its own.
  const ownGoogle = agent?.googleAccess === 'own' && onRunner && !googleBusy ? agent : null;
  const ownId = ownGoogle?.id;
  const ownOrg = ownGoogle?.orgId;
  useEffect(() => {
    if (!engine || !googleOpen || !ownId || !ownOrg) return;
    let current = true;
    getCloudAccount(engine, ownOrg, ownId)
      .then((a) => current && setGoogleAccount(a.email))
      .catch((e) => current && setError(`No hemos podido preparar su cuenta de Google Cloud. ${describeError(e).text}`));
    return () => {
      current = false;
    };
  }, [engine, googleOpen, ownId, ownOrg]);
  const palette = usePalette();
  // One switch per service: a provider with several accounts (mailboxes) is given or not as a whole.
  const accounts = items
    // A provider this build doesn't know (a newer catalogue) is left out, never a crash.
    .filter((c) => c.kind === 'account' && ACCOUNT_PROVIDERS.includes(c.provider as AccountProvider))
    .reduce<{ id: string; provider: string; hint: string }[]>((list, c) => {
      const same = list.find((x) => x.provider === c.provider);
      if (same) same.hint = `${same.hint}, ${c.hint}`;
      else list.push({ id: c.id, provider: c.provider, hint: c.hint });
      return list;
    }, []);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setAgent(await getAgent(supabase, id));
    } catch (e) {
      setError(describeError(e).text);
      setAgent(null);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (agent === undefined || (agent && loading && accounts.length === 0) || (onRunner && !secrets.loaded)) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={error ?? undefined} />;

  // «Every account» (null) leaves out the explicit-grant connectors (a bank): an owner turns those on one by one.
  const uses = (provider: string) => (agent.accounts === null ? grantedByDefault(provider) : agent.accounts.includes(provider));

  const toggle = async (provider: string, on: boolean) => {
    const before = agent;
    const chosen = accounts.map((a) => a.provider).filter((p) => (p === provider ? on : uses(p)));
    // Exactly the default ones on is «every account», including the ones connected later; an explicit one on makes a list.
    const defaults = accounts.filter((a) => grantedByDefault(a.provider));
    const tools = chosen.length === defaults.length && chosen.every(grantedByDefault) ? null : chosen;
    setAgent({ ...agent, accounts: tools });
    setError(null);
    try {
      await setAgentAccounts(supabase, agent.id, tools);
    } catch (e) {
      setAgent(before);
      setError(`No se ha guardado. ${describeError(e).text}`);
    }
  };

  // The organisation's keys, then any the agent names that nobody has stored.
  const given = keysChoice ?? [...new Set(Object.values(agent.secrets ?? {}))];
  const keys = [
    ...secrets.items.map((k) => ({ name: k.name, label: k.label, maker: k.maker, note: k.storedAt ? null : 'Espera a que la apruebe quien es propietario' })),
    ...given
      .filter((n) => !secrets.items.some((k) => k.name === n))
      .sort()
      .map((n) => ({ name: n, label: secretLabelFromName(n), maker: null, note: 'Falta guardarla en Conexiones' })),
  ];

  const toggleKey = async (name: string, on: boolean) => {
    const names = on ? [...given, name] : given.filter((n) => n !== name);
    const save = ++keysSave.current;
    setKeysChoice(names);
    setError(null);
    try {
      await setAgentKeys(supabase, agent.id, names);
      const fresh = await getAgent(supabase, agent.id);
      if (save === keysSave.current) setAgent(fresh);
    } catch (e) {
      if (save === keysSave.current) setError(`No se ha guardado. ${describeError(e).text}`);
    } finally {
      // A later toggle owns the switches until it is saved.
      if (save === keysSave.current) setKeysChoice(null);
    }
  };

  const chooseGoogle = async (access: AgentGoogleAccess) => {
    if (googleBusy || access === agent.googleAccess) return;
    const before = agent.googleAccess;
    setGoogleBusy(true);
    setAgent((a) => a && { ...a, googleAccess: access });
    setError(null);
    try {
      await setAgentGoogle(supabase, agent.id, access);
    } catch (e) {
      setAgent((a) => a && { ...a, googleAccess: before });
      setError(`No se ha guardado. ${describeError(e).text}`);
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16">
      <Stack.Screen options={{ title: 'Herramientas' }} />
      {accounts.length === 0 ? (
        <Notice
          title="Aún no hay cuentas conectadas"
          body={`Conecta las cuentas de la empresa y elige aquí cuáles usa ${agent.name}.`}
          action={<Button label="Ir a Conexiones" onPress={() => router.push('/empresa/conexiones')} />}
        />
      ) : (
        <ListSection
          header={onRunner ? 'Cuentas' : undefined}
          footer={
            agent.accounts === null
              ? `${agent.name} usa todas, también las que conectéis más adelante.`
              : `${agent.name} usa solo las marcadas. Las que conectéis más adelante no, hasta que las marques.`
          }
        >
          {accounts.map((a) => {
            const name = connectorFor(a.provider as AccountProvider).name;
            return (
              <ListRow
                key={a.id}
                leading={<ConnectorLogo id={a.provider} name={name} size={36} />}
                title={name}
                subtitle={a.hint}
                trailing={
                  <Switch
                    accessibilityLabel={`${agent.name} usa ${name}`}
                    value={uses(a.provider)}
                    onValueChange={(on) => void toggle(a.provider, on)}
                  />
                }
              />
            );
          })}
        </ListSection>
      )}
      {onRunner ? (
        <ListSection header="Claves" footer={`${agent.name} recibe las marcadas en su próxima ejecución, nunca en un mensaje.`}>
          {keys.map((k) => (
            <ListRow
              key={k.name}
              testID={`agent-key-${k.name}`}
              leading={<KeyLogo maker={k.maker} name={k.label} keyName={k.name} size={36} />}
              title={k.label}
              subtitle={k.note ?? undefined}
              trailing={
                <Switch accessibilityLabel={`${agent.name} usa ${k.label}`} value={given.includes(k.name)} onValueChange={(on) => void toggleKey(k.name, on)} />
              }
            />
          ))}
          <ListRow
            title="Añadir clave"
            leading={<Icon icon={Plus} size={20} color={palette.accent} weight="bold" />}
            href="/empresa/conexiones/clave"
          />
        </ListSection>
      ) : null}
      {onRunner ? (
        <ListSection
          header="Google Cloud"
          choice={googleOpen ? 'Google Cloud' : undefined}
          footer={
            googleOpen && agent.googleAccess === 'own' ? (
              <>
                {'En IAM de tu proyecto, da a esta cuenta solo los permisos que necesite:\n'}
                <Text selectable className="font-mono text-footnote text-ink">
                  {googleAccount ?? '…'}
                </Text>
              </>
            ) : undefined
          }
        >
          {googleOpen ? (
            GOOGLE_CHOICES.map((c) => (
              <ListRow key={c.access} title={c.title} subtitle={c.subtitle} checked={agent.googleAccess === c.access} onPress={() => void chooseGoogle(c.access)} />
            ))
          ) : (
            <ListRow title={GOOGLE_CHOICES.find((c) => c.access === agent.googleAccess)!.title} chevron onPress={() => setGoogleOpen(true)} />
          )}
        </ListSection>
      ) : null}
      <ErrorText>{error ?? (onRunner ? secrets.error : null)}</ErrorText>
    </ScrollView>
  );
}
