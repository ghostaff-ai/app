import { type KeyRow, keyRows, MAIN_AGENT_NAME, spendUse } from '@ghostaff/shared';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useCallback, useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Avatar } from '@/components/chat/Avatar';
import { AiSpend } from '@/components/connections/AiSpend';
import { WeekBar, weekText } from '@/components/connections/AiUsage';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { KeyListRow } from '@/components/connections/ConnectionsList';
import { Brain, ChatCircleDots, FolderSimple, Handshake, LinkSimple, PencilSimple, Plus, Tray, UserPlus } from '@/components/icons';
import { SpaceButton } from '@/components/SpacesMenu';
import { ListRow, ListSection, RowIcon, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { aiAccountName, failingText, toolRows, usdLabel } from '@/lib/connections';
import { selection } from '@/lib/haptics';
import { useAgents } from '@/lib/hooks/useAgents';
import { useMembers } from '@/lib/hooks/useChat';
import { useClaudeLimits, useConnections, useSpendUsage } from '@/lib/hooks/useConnections';
import { useExternalParties } from '@/lib/hooks/useExternalParties';
import { useOrgSecrets } from '@/lib/hooks/useOrgSecrets';
import { keysByService } from '@/lib/keys';
import { DESKTOP_CONTENT_MAX_WIDTH, EMPRESA_SECTIONS, type EmpresaSection, empresaSectionOf, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useTabBarSpace, useTabScreenTop } from '@/lib/tabs';

// Empresa, the third tab, called Perfil in a personal space, which is otherwise
// the same page (spaces.ts): the overview of the organisation's Ghostaff
// (empresa-sections.md). Its name on top with its logo, which opens the spaces, «Tu cuenta» and
// signing out (SpacesMenu); where its AI goes (AiSpend); then its sections, one at a time: Cerebro,
// its memory, what the main agent filed (business-brain.md), Registro, Archivos, who it works with
// outside (external-parties.md) and, for a company's owner, its name and logo; its AI accounts in the
// order the agents use them; Herramientas, every account and key its agents work with, each by itself
// with its service's logo, a failing or missing one marked; and the people in it and inviting more.
// A section with something failing carries a dot, since only one is on view. The one on view is the page's
// `?seccion=`, so the desktop's sidebar, which lists the same sections under Empresa, can open one.

type Section = EmpresaSection;

/** One row of Herramientas: an outside account, or a key whose service we know, ordered together by service. */
type Tool = { kind: 'account'; service: string; account: ReturnType<typeof toolRows>[number] } | { kind: 'key'; service: string; key: KeyRow };

export default function Empresa() {
  const top = useTabScreenTop();
  const bottom = useTabBarSpace();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { session } = useAuth();
  const section = empresaSectionOf(useLocalSearchParams<{ seccion?: string }>().seccion);
  const orgId = active?.id ?? null;
  const connections = useConnections(orgId);
  const usage = useSpendUsage(orgId);
  const { members, reload: reloadMembers } = useMembers(orgId);
  const externals = useExternalParties(orgId);
  const agents = useAgents(orgId);
  const secrets = useOrgSecrets(orgId);
  const { reload: reloadConnections } = connections;
  const { reload: reloadAgents } = agents;
  const { reload: reloadUsage } = usage;
  const { reload: reloadSecrets } = secrets;
  useFocusEffect(
    useCallback(() => {
      void reloadConnections();
      void reloadMembers();
      void reloadAgents();
      void reloadUsage();
      void reloadSecrets();
    }, [reloadConnections, reloadMembers, reloadAgents, reloadUsage, reloadSecrets]),
  );
  const aiAccounts = useMemo(() => connections.items.filter((i) => i.kind === 'ai'), [connections.items]);
  // A subscription whose week nobody knows is asked now, so every account shows its bar.
  const readingLimits = useClaudeLimits(orgId, aiAccounts);
  const keys = useMemo(() => keysByService(keyRows(secrets.items, agents.items)), [secrets.items, agents.items]);
  const tools = useMemo(
    (): Tool[] =>
      [
        ...toolRows(connections.items).map((account): Tool => ({ kind: 'account', service: account.service, account })),
        ...keys.known.map(({ row, service }): Tool => ({ kind: 'key', service, key: row })),
      ].sort((a, b) => a.service.localeCompare(b.service, 'es')),
    [connections.items, keys.known],
  );
  if (!active) return null;
  const owner = active.role === 'owner';
  const aiFailing = aiAccounts.some((a) => a.status === 'failing');
  // Under each AI account's name, how far into its week a subscription is (a bar), or what a key cost this month.
  const monthCost = new Map(spendUse(usage.rows, usage.month).byAccount.map((a) => [a.connectionId, a.costUsd ?? 0]));
  const aiLine = (a: (typeof aiAccounts)[number]) =>
    a.status === 'failing'
      ? failingText(a.statusReason)
      : a.provider === 'claude'
        ? readingLimits.has(a.id)
          ? 'Suscripción · consultando su semana…'
          : weekText(a)
        : usage.loaded
          ? `${usdLabel(monthCost.get(a.id) ?? 0)} este mes`
          : undefined;
  // A key an agent needs and nobody stored, or one its service stopped taking, is as broken as a failing account.
  const keyBroken = (k: KeyRow) => !k.secret || (!k.secret.pendingAt && k.secret.status === 'missing');
  const toolsFailing = tools.some((t) => (t.kind === 'account' ? t.account.failing : keyBroken(t.key))) || keys.other.some(keyBroken);
  const openKey = (k: KeyRow) => router.push(`/empresa/conexiones/clave?name=${encodeURIComponent(k.name)}` as never);
  const failing: Partial<Record<Section, boolean>> = { tools: toolsFailing, ai: aiFailing };
  const sections = EMPRESA_SECTIONS.map((s) => ({ value: s.id, slug: s.slug, label: s.label, failing: failing[s.id] }));

  const content: Record<Section, ReactNode> = {
    tools: (
      <>
        <ListSection flush footer={[connections.error, secrets.error].filter(Boolean).join(' ') || undefined}>
          {tools.map((t) =>
            t.kind === 'account' ? (
              <ListRow
                key={t.account.id}
                testID={`tool-${t.account.id}`}
                leading={<ConnectorLogo id={t.account.logo} name={t.account.service} size={32} />}
                title={t.account.title}
                subtitle={t.account.subtitle ?? undefined}
                trailing={t.account.failing ? <Text className="text-footnote font-medium text-no">Falla</Text> : undefined}
                chevron
                onPress={() => router.push(t.account.href as never)}
              />
            ) : (
              <KeyListRow key={t.key.name} row={t.key} said="Clave" chevron onPress={() => openKey(t.key)} />
            ),
          )}
          {connections.loaded && secrets.loaded && tools.length === 0 && keys.other.length === 0 ? <ListRow title="Aún no hay ninguna conectada" /> : null}
          <ListRow testID="open-tools" leading={<RowIcon icon={Plus} />} title="Añadir herramienta" chevron onPress={() => router.push('/empresa/conexiones/anadir')} />
        </ListSection>
        {keys.other.length ? (
          <ListSection header="Otras claves">
            {keys.other.map((k) => (
              <KeyListRow key={k.name} row={k} chevron onPress={() => openKey(k)} />
            ))}
          </ListSection>
        ) : null}
      </>
    ),
    ai: (
      <ListSection flush footer={connections.error ?? undefined}>
        {aiAccounts.map((a) => (
          <ListRow
            key={a.id}
            testID={`ai-account-${a.id}`}
            leading={<ConnectorLogo id={`ai-${a.provider}`} name={aiAccountName(a)} size={32} />}
            title={aiAccountName(a)}
            subtitle={aiLine(a)}
            below={a.provider === 'claude' ? <WeekBar connection={a} testID={`ai-week-${a.id}`} /> : undefined}
            trailing={a.status === 'failing' ? <Text className="text-footnote font-medium text-no">Revisar</Text> : undefined}
            chevron
            onPress={() => router.push(`/empresa/conexiones/ia/${a.provider}?id=${a.id}` as never)}
          />
        ))}
        {/* Their order, which one goes first, and adding another: all in Conexiones. */}
        <ListRow
          testID="open-connections"
          leading={<RowIcon icon={LinkSimple} />}
          title="Conexiones"
          subtitle={connections.loaded && aiAccounts.length === 0 ? 'Aún no hay ninguna cuenta de IA' : 'Añadir otra y elegir cuál va primero'}
          chevron
          onPress={() => router.push('/empresa/conexiones')}
        />
      </ListSection>
    ),
    people: (
      <ListSection flush footer={`Firmas como ${active.displayName}`}>
        {members.map((m) => (
          <ListRow
            key={m.userId}
            leading={<Avatar name={m.displayName} id={m.userId} size={32} />}
            title={m.userId === session?.user.id ? `${m.displayName} (tú)` : m.displayName}
            value={m.role === 'owner' ? 'Propietario' : undefined}
            // An owner opens anyone; a member, only themselves, to leave. A personal space is always its person's.
            {...(active.kind === 'company' && (owner || m.userId === session?.user.id)
              ? { testID: `person-${m.userId}`, chevron: true, onPress: () => router.push(`/empresa/persona/${m.userId}`) }
              : {})}
          />
        ))}
        {/* Nobody is invited to a personal space (welcome-and-spaces.md): the database refuses it too. */}
        {owner && active.kind === 'company' ? <ListRow leading={<RowIcon icon={UserPlus} />} title="Invitar a alguien" chevron onPress={() => router.push('/invitar')} /> : null}
      </ListSection>
    ),
    memory: (
      <ListSection flush>
        <ListRow
          testID="open-memory"
          leading={<RowIcon icon={Brain} />}
          title={`Lo que sabe ${MAIN_AGENT_NAME}`}
          subtitle="Lo último que ha aprendido, y cada archivo"
          chevron
          onPress={() => router.push('/empresa/memoria')}
        />
        {/* Dirección's questions are a personal space's only (direccion-goes-after-you.md, decision 2). */}
        {active.kind === 'personal' ? (
          <ListRow
            testID="check-ins"
            leading={<RowIcon icon={ChatCircleDots} />}
            title={`Preguntas de ${MAIN_AGENT_NAME}`}
            subtitle="Lo que te pregunta cada día, y a qué hora"
            chevron
            onPress={() => router.push('/empresa/preguntas')}
          />
        ) : null}
        <ListRow leading={<RowIcon icon={Tray} />} title="Registro" subtitle="Lo decidido, lo último primero" chevron onPress={() => router.push('/empresa/registro')} />
        <ListRow testID="files" leading={<RowIcon icon={FolderSimple} />} title="Archivos" subtitle="Fotos y documentos de los chats" chevron onPress={() => router.push('/archivos')} />
        <ListRow
          testID="open-externals"
          leading={<RowIcon icon={Handshake} />}
          title="Con quién trabajáis"
          subtitle="Personas, empresas y servicios de fuera"
          value={externals.loaded && externals.items.length ? String(externals.items.length) : undefined}
          chevron
          onPress={() => router.push('/empresa/externos')}
        />
        {/* A company's owner changes its name and logo; a personal space has neither. */}
        {owner && active.kind === 'company' ? (
          <ListRow testID="edit-org" leading={<RowIcon icon={PencilSimple} />} title="Nombre y logo" chevron onPress={() => router.push('/empresa/editar')} />
        ) : null}
      </ListSection>
    ),
  };

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 16,
        paddingBottom: 24 + bottom,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="never"
    >
      <View className="px-1">
        <ScreenTitle right={<View className="ml-3"><SpaceButton /></View>}>{active.name}</ScreenTitle>
      </View>

      {/* By organisation: what was taken out of one's ring says nothing of another's. */}
      <AiSpend key={active.id} usage={usage} agents={agents.items} aiAccounts={aiAccounts} />

      <View accessibilityRole="tablist" className={`mt-4 flex-row border-b border-line ${desktop ? 'gap-6' : 'justify-between'}`}>
        {sections.map((s) => {
          const on = s.value === section;
          return (
            <Pressable
              key={s.value}
              testID={`section-${s.value}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={s.failing ? `${s.label}, algo falla` : s.label}
              onPress={() => {
                if (on) return;
                selection();
                router.setParams({ seccion: s.slug });
              }}
              hitSlop={{ left: 5, right: 5 }}
              className={`-mb-px min-h-11 flex-row items-center border-b-2 px-0.5 active:opacity-60 ${on ? 'border-ink' : 'border-transparent'}`}
            >
              <Text className={`text-[14px] ${on ? 'font-semibold text-ink' : 'font-medium text-muted'}`}>{s.label}</Text>
              {s.failing ? <View testID={`section-failing-${s.value}`} className="ml-1 h-1.5 w-1.5 rounded-full bg-no" /> : null}
            </Pressable>
          );
        })}
      </View>
      <View className="mt-3">{content[section]}</View>
    </ScrollView>
  );
}
