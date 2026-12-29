import { agentsCanUse, type AiPick, type CatalogueConnector, type Connection, CONNECTORS, type KeyRow, keyRows, secretLabelFromName, summarizeUsage } from '@ghostaff/shared';
import { setAiOrder } from '@ghostaff/shared/services';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { ConnectorLogo, KeyLogo } from '@/components/connections/ConnectorLogo';
import { guidedRows } from '@/components/connections/GuidedAccesses';
import { PendingGuides } from '@/components/connections/PendingGuides';
import { ArrowDown, ArrowUp, LockSimple, Icon, Plus } from '@/components/icons';
import { Button, ListRow, ListSection, ScreenTitle } from '@/components/ui';
import { aiAccountName, aiUsageLine } from '@/lib/connections';
import { namesList } from '@/lib/keys';
import { useAgents } from '@/lib/hooks/useAgents';
import { useAiPick, useAiUsage, useConnections, useEngine } from '@/lib/hooks/useConnections';
import { useOrgSecrets } from '@/lib/hooks/useOrgSecrets';
import { usePendingGuides } from '@/lib/hooks/usePendingGuides';
import { desktopSection, useIsDesktop, useReplacesBeside } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { useTabStackScreenTop } from '@/lib/tabs';
import { usePalette } from '@/lib/theme';

// The organisation's connections: only what it has connected (Álvaro,
// 2026-11-22), its AI accounts and then its accounts on outside services.
// «Añadir conexión» opens everything it could connect (conexiones/anadir). A
// row opens the connection's page (conexiones/[id], conexiones/ia/[provider]?id=),
// where it is checked or removed. The AI accounts are listed in the order the
// agents try them, each with its usage, and an owner moves them up and down
// (multiple-ai-accounts.md). The ones an owner deactivated, or added and not activated yet, go apart
// below, with no place in the order. With two Claude subscriptions or more, an owner
// also chooses which one they use first: the first in the list, or the one with
// the most use to lose at its weekly reset (decision 2). The engine keeps every token and key in the vault;
// this screen only ever sees an account's email or a key's last 4 characters.
// «Accesos de tus agentes» lists the guided accesses (an agent's own user or key in
// an app, given through a guide) with «Quitar» for owners (guided-access.md), and
// «Pendientes de aprobar», first and for owners only, the guides members did that
// wait for an owner. «Claves» lists the organisation's keys and passwords, each with
// the agents that get it, and the ones an agent needs that nobody stored
// (secrets-from-the-app.md); a row opens the key's page (conexiones/clave?name=).
// On a phone it is Empresa's Conexiones page; on a desktop the column beside
// the open connection (docs/plans/ongoing/desktop-web.md), with its row marked.

export function ConnectionsList() {
  const c = usePalette();
  const { active } = useActiveOrg();
  const { items, reload } = useConnections(active?.id ?? null);
  const usage = useAiUsage(active?.id ?? null);
  const aiAccounts = useMemo(() => items.filter((i) => i.kind === 'ai' && i.forAgents), [items]);
  const aiOff = useMemo(() => items.filter((i) => i.kind === 'ai' && !i.forAgents), [items]);
  const accounts = useMemo(
    () =>
      items
        .filter((i) => i.kind === 'account')
        .flatMap((conn) => {
          const connector = (CONNECTORS as readonly CatalogueConnector[]).find((x) => x.id === conn.provider);
          return connector ? [{ conn, connector }] : [];
        })
        .sort((a, b) => a.connector.name.localeCompare(b.connector.name, 'es')),
    [items],
  );
  const guided = useMemo(() => items.filter((i) => i.kind === 'guided'), [items]);
  const { items: agents, loading: agentsLoading } = useAgents(active?.id ?? null);
  const secrets = useOrgSecrets(active?.id ?? null);
  const keys = useMemo(() => keyRows(secrets.items, agents), [secrets.items, agents]);
  const engine = useEngine();
  const pending = usePendingGuides(active?.id ?? null, active?.role === 'owner');
  const [moveError, setMoveError] = useState<string | null>(null);
  const aiPick = useAiPick(active?.id ?? null);
  const desktop = useIsDesktop();
  const top = useTabStackScreenTop();
  const replace = useReplacesBeside();
  const path = usePathname();
  // `id` is the AI account's on its page (ia/[provider]?id=), the connector's on an account's; `name` a key's.
  const params = useGlobalSearchParams<{ id?: string; name?: string }>();
  if (!active) return null;
  const orgId = active.id;
  const owner = active.role === 'owner';
  const section = desktopSection(path);
  const open = desktop && section.list === 'connections' ? section.open : null;
  // A button, not a link like the other rows: its up and down buttons sit inside it.
  const openAi = (conn: Connection) => {
    const href = `/empresa/conexiones/ia/${conn.provider}?id=${conn.id}` as const;
    if (replace) router.replace(href);
    else router.push(href);
  };
  const openKey = (name: string | null) => {
    const href = name ? `/empresa/conexiones/clave?name=${encodeURIComponent(name)}` : '/empresa/conexiones/clave';
    if (replace) router.replace(href as never);
    else router.push(href as never);
  };
  const move = async (from: number, to: number) => {
    const ids = aiAccounts.map((a) => a.id);
    const [moved] = ids.splice(from, 1);
    if (!moved) return;
    ids.splice(to, 0, moved);
    // The order names every account: the deactivated ones stay behind.
    ids.push(...aiOff.map((a) => a.id));
    setMoveError(null);
    try {
      await setAiOrder(supabase, orgId, ids);
    } catch {
      setMoveError('No hemos podido cambiar el orden. Inténtalo de nuevo.');
    }
    await reload();
  };
  const subscriptions = aiAccounts.filter((a) => a.provider === 'claude').length;
  const mostLeft = aiPick.pick === 'most_left';

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerClassName={desktop ? 'pb-10' : 'pb-16'}
      contentContainerStyle={{ paddingTop: top }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <View className={desktop ? 'px-4' : 'px-5 pt-3'}>
        <ScreenTitle>Conexiones</ScreenTitle>
        <View className="flex-row items-start">
          <View className="mt-0.5">
            <Icon icon={LockSimple} size={16} color={c.muted} weight="regular" />
          </View>
          <Text className="ml-2 flex-1 text-footnote text-muted">
            Tus agentes trabajan con las cuentas que ya usas: entras tú y aceptas. Lo que no tiene botón para entrar lo guardas como clave, cifrada.
          </Text>
        </View>
        <View className={`mt-4 ${desktop ? 'self-start' : ''}`}>
          <Button testID="add-connection" label="Añadir conexión" icon={Plus} onPress={() => router.push('/empresa/conexiones/anadir')} />
        </View>
      </View>

      <View className={desktop ? 'px-4' : 'px-5'}>
        <PendingGuides
          items={pending.items}
          failed={pending.failed}
          reload={pending.reload}
          decide={async (id, d) => {
            const problem = await pending.decide(id, d);
            // An approval, here or by someone else first, writes the agent's access: «Accesos de tus agentes» shows it.
            await reload();
            return problem;
          }}
        />

        {aiAccounts.length > 0 ? (
          <ListSection
            header="IA"
            footer={
              moveError ??
              (aiAccounts.length > 1
                ? mostLeft && subscriptions > 0
                  ? 'Tus agentes usan primero la suscripción de Claude con más uso por gastar antes de que se renueve. Las claves de API y Google Cloud van después, salvo que pongas una la primera.'
                  : 'Tus agentes usan la primera. Si falla o llega a su límite, siguen con la siguiente.'
                : 'Tus agentes trabajan con esta cuenta, y su factura llega a tu nombre.')
            }
          >
            {aiAccounts.map((conn, i) => (
              <ListRow
                key={conn.id}
                testID={`ai-account-${i + 1}`}
                leading={<ConnectorLogo id={`ai-${conn.provider}`} name={aiAccountName(conn)} size={36} />}
                title={`${i + 1}. ${aiAccountName(conn)}`}
                subtitle={aiUsageLine(conn, summarizeUsage(usage.rows, conn.id))}
                controls={
                  owner && aiAccounts.length > 1 ? (
                    <MoveButtons conn={conn} n={i + 1} first={i === 0} last={i === aiAccounts.length - 1} onMove={(by) => void move(i, i + by)} />
                  ) : undefined
                }
                trailing={
                  !(owner && aiAccounts.length > 1) && conn.status === 'failing' ? (
                    <Text className="text-footnote font-medium text-no">Revisar</Text>
                  ) : undefined
                }
                chevron={!desktop}
                selected={desktop ? open === 'ia' && params.id === conn.id : undefined}
                onPress={() => openAi(conn)}
              />
            ))}
          </ListSection>
        ) : (
          <Text testID="no-ai" className="mt-6 px-1 text-base leading-[22px] text-muted">
            {aiOff.length > 0
              ? 'No hay ninguna cuenta de IA activa, y sin una tus agentes no pueden contestar. Abre una de estas y actívala.'
              : 'Aún no hay ninguna cuenta de IA, y sin una tus agentes no pueden contestar. Añádela con «Añadir conexión».'}
          </Text>
        )}

        {aiOff.length > 0 ? (
          <ListSection header="IA desactivada" footer="Guardadas, sin que tus agentes las usen. Abre una para activarla.">
            {aiOff.map((conn, i) => (
              <ListRow
                key={conn.id}
                testID={`ai-account-off-${i + 1}`}
                leading={<ConnectorLogo id={`ai-${conn.provider}`} name={aiAccountName(conn)} size={36} />}
                title={aiAccountName(conn)}
                chevron={!desktop}
                selected={desktop ? open === 'ia' && params.id === conn.id : undefined}
                onPress={() => openAi(conn)}
              />
            ))}
          </ListSection>
        ) : null}

        {/* Shown with one subscription too while it is chosen, so it can be undone where it was made. */}
        {owner && aiPick.pick && (subscriptions > 1 || mostLeft) ? (
          <ListSection header="Qué cuenta usan primero" choice="Qué cuenta usan primero" footer={aiPick.error ?? undefined}>
            {PICKS.map((p) => (
              <ListRow
                key={p.value}
                testID={`ai-pick-${p.value}`}
                title={p.title}
                subtitle={p.line}
                checked={aiPick.pick === p.value}
                onPress={aiPick.pick === p.value ? () => {} : () => void aiPick.choose(p.value)}
              />
            ))}
          </ListSection>
        ) : null}

        {accounts.length > 0 ? (
          <ListSection header="Cuentas">
            {accounts.map(({ conn, connector }) => (
              <ListRow
                key={conn.id}
                testID={`connector-${connector.id}`}
                leading={<ConnectorLogo id={connector.id} name={connector.name} size={36} />}
                title={connector.name}
                subtitle={conn.hint}
                trailing={conn.status === 'failing' ? <Text className="text-footnote font-medium text-no">Revisar</Text> : undefined}
                chevron={!desktop}
                selected={desktop ? open === connector.id : undefined}
                href={`/empresa/conexiones/${connector.id}`}
                replace={replace}
              />
            ))}
          </ListSection>
        ) : null}

        {/* Google Cloud, once an agent works with it (customer-cloud-access.md); before that it is in «Añadir conexión». */}
        {agents.some((a) => a.googleAccess !== 'off') ? (
          <ListSection header="Datos">
            <ListRow
              testID="open-google-cloud"
              leading={<ConnectorLogo id="google-cloud" name="Google Cloud" size={36} />}
              title="Google Cloud"
              subtitle="Lo que tus agentes leen y escriben en él"
              chevron={!desktop}
              selected={desktop ? open === 'google-cloud' : undefined}
              href="/empresa/conexiones/google-cloud"
              replace={replace}
            />
          </ListSection>
        ) : null}

        {keys.length > 0 ? (
          <ListSection header="Claves" footer="Claves y contraseñas de servicios sin botón para entrar. Se guardan cifradas y nadie puede volver a verlas.">
            {keys.map((k) => (
              <KeyListRow
                key={k.name}
                row={k}
                selected={desktop ? open === 'clave' && params.name === k.name : undefined}
                chevron={!desktop}
                onPress={() => openKey(k.name)}
              />
            ))}
            <ListRow testID="add-key" title="Añadir clave" leading={<Icon icon={Plus} size={20} color={c.accent} weight="bold" />} onPress={() => openKey(null)} />
          </ListSection>
        ) : null}

        {/* Keys for a system of the company's own (approvals-and-autonomy.md PR 1): owners only. */}
        {owner ? (
          <ListSection footer="Para que un sistema vuestro sepa qué ha respondido una persona, o avise en el chat de un agente.">
            <ListRow testID="open-answer-keys" title="Claves para vuestros sistemas" chevron href="/empresa/claves-lectura" />
          </ListSection>
        ) : null}

        {guided.length > 0 ? (
          <ListSection header="Accesos de tus agentes" footer="Cada uno es el usuario propio de un agente en una app tuya. Solo ese agente lo usa.">
            {guidedRows({ items: guided, agents, agentsLoading, owner, engine, onRemoved: () => void reload() })}
          </ListSection>
        ) : null}
      </View>
    </ScrollView>
  );
}

/** The two ways an owner picks which AI account the agents use first (multiple-ai-accounts.md, decision 2). */
const PICKS: readonly { value: AiPick; title: string; line: string }[] = [
  { value: 'order', title: 'En el orden de la lista', line: 'La primera. Si falla o llega a su límite, la siguiente.' },
  { value: 'most_left', title: 'La que tenga más uso libre', line: 'La suscripción con más uso por gastar antes de que se renueve.' },
];

/**
 * One key in Claves (here and on Empresa): its label, the agents that get it, and whether it waits, failed or is
 * missing. Among Empresa's tools, `said` says what it is first («Clave»).
 */
export function KeyListRow({ row, selected, chevron, said, onPress }: { row: KeyRow; selected?: boolean; chevron: boolean; said?: string; onPress: () => void }) {
  const label = row.secret?.label ?? secretLabelFromName(row.name);
  const users = row.agents.map((a) => a.name);
  const flag = row.secret?.pendingAt ? 'Por aprobar' : !agentsCanUse(row) ? 'Aún no se usa' : !row.secret ? 'Falta' : row.secret.status === 'missing' ? 'Revisar' : null;
  return (
    <ListRow
      testID={`key-${row.name}`}
      leading={<KeyLogo maker={row.secret?.maker ?? null} name={label} keyName={row.name} size={36} />}
      title={label}
      subtitle={[said, users.length ? namesList(users) : 'Ningún agente la usa'].filter(Boolean).join(' · ')}
      trailing={flag ? <Text className={`text-footnote font-medium ${flag === 'Por aprobar' || flag === 'Aún no se usa' ? 'text-muted' : 'text-no'}`}>{flag}</Text> : undefined}
      chevron={chevron}
      selected={selected}
      onPress={onPress}
    />
  );
}

/** Up and down for one AI account: its place in the order the agents try them. */
function MoveButtons({ conn, n, first, last, onMove }: { conn: Connection; n: number; first: boolean; last: boolean; onMove: (by: -1 | 1) => void }) {
  const c = usePalette();
  const name = aiAccountName(conn);
  const button = (by: -1 | 1, off: boolean) => (
    <Pressable
      testID={`ai-${by < 0 ? 'up' : 'down'}-${n}`}
      accessibilityRole="button"
      accessibilityLabel={by < 0 ? `Subir ${name}` : `Bajar ${name}`}
      accessibilityState={{ disabled: off }}
      disabled={off}
      hitSlop={6}
      onPress={() => onMove(by)}
      className="h-9 w-9 items-center justify-center rounded-full active:bg-sunk"
    >
      <Icon icon={by < 0 ? ArrowUp : ArrowDown} size={18} color={off ? c.line : c.muted} weight="regular" />
    </Pressable>
  );
  return (
    <View className="flex-row">
      {button(-1, first)}
      {button(1, last)}
    </View>
  );
}
