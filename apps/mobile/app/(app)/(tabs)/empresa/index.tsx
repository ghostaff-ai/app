import { keyRows, MAIN_AGENT_NAME } from '@ghostaff/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Avatar } from '@/components/chat/Message';
import { AiSpend } from '@/components/connections/AiSpend';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { KeyListRow } from '@/components/connections/ConnectionsList';
import { Brain, Buildings, CaretDown, ChatCircleDots, FolderSimple, Handshake, Icon, LinkSimple, PencilSimple, SignOut, Tray, User, UserPlus } from '@/components/icons';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { ListRow, ListSection, Pill, RowIcon } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { aiAccountName, failingText, toolChips } from '@/lib/connections';
import { useAgents } from '@/lib/hooks/useAgents';
import { useMembers } from '@/lib/hooks/useChat';
import { useConnections, useMonthAiUsage } from '@/lib/hooks/useConnections';
import { useExternalParties } from '@/lib/hooks/useExternalParties';
import { useOrgSecrets } from '@/lib/hooks/useOrgSecrets';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useTabScreenTop } from '@/lib/tabs';
import { usePalette } from '@/lib/theme';

// Empresa, the third tab, called Perfil in a personal space, which is otherwise
// the same page (spaces.ts): the overview of the organisation's Ghostaff
// (empresa-equipo-decision.md, decision 1). Its name on top opens the switcher;
// then what the AI cost this month and each subscription's week (AiSpend); the
// tools its agents work with, a failing one marked; its AI accounts in the
// order the agents use them; its keys, each with its maker's logo; the people in it and inviting more; its memory,
// what the main agent filed (business-brain.md), Registro, Archivos and who it
// works with outside (external-parties.md); and at the end its name and logo for
// a company's owner, «Tu cuenta» (your photo, WhatsApp and Instagram, yours in
// every space), switching and signing out. Each agent's goals (AreaGoals) move to
// Equipo's cards (decision 4).

/** How many keys Empresa lists before «Ver las n claves». */
const KEYS_SHOWN = 5;

export default function Empresa() {
  const c = usePalette();
  const top = useTabScreenTop();
  const desktop = useIsDesktop();
  const { active, organizations } = useActiveOrg();
  const { session, signOut } = useAuth();
  const orgId = active?.id ?? null;
  const connections = useConnections(orgId);
  const usage = useMonthAiUsage(orgId);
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
  const tools = useMemo(() => toolChips(connections.items), [connections.items]);
  const keys = useMemo(() => keyRows(secrets.items, agents.items), [secrets.items, agents.items]);
  if (!active) return null;
  const owner = active.role === 'owner';
  const others = organizations.length > 1;

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 64,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Pressable
        testID="org-name"
        accessibilityRole="button"
        accessibilityLabel={`${active.name}. Cambiar de espacio`}
        onPress={() => router.push('/organizaciones')}
        hitSlop={8}
        className="min-h-11 max-w-full flex-row items-center self-start active:opacity-60"
      >
        <View className="mr-2.5">
          <SpaceAvatar space={active} size={34} />
        </View>
        {/* A long name wraps onto a second line, so the chevron always stays in view. */}
        <Text accessibilityRole="header" className="shrink font-display text-title text-ink" numberOfLines={2}>
          {active.name}
        </Text>
        <View className="ml-2 mt-1">
          <Icon icon={CaretDown} size={18} color={c.muted} weight="bold" />
        </View>
      </Pressable>
      <Text className="mt-1 text-base text-muted">
        Firmas como {active.displayName}
      </Text>

      <AiSpend usage={usage} agents={agents.items} aiAccounts={aiAccounts} />

      <ListSection header="Herramientas" footer={connections.error ?? undefined}>
        {connections.loaded ? (
          <View className="flex-row flex-wrap gap-2 px-4 py-3">
            {tools.length ? (
              tools.map((t) => (
                <Pill
                  key={t.id}
                  testID={`tool-${t.connector}`}
                  leading={<ConnectorLogo id={t.connector} name={t.name} size={20} />}
                  label={t.failing ? `${t.name} · falla` : t.name}
                  tone={t.failing ? 'danger' : 'default'}
                />
              ))
            ) : (
              <Text className="text-base text-muted">Aún no hay ninguna conectada.</Text>
            )}
          </View>
        ) : null}
        <ListRow testID="open-tools" title="Añadir o cambiar herramientas" chevron onPress={() => router.push('/empresa/conexiones')} />
      </ListSection>

      <ListSection header="IA">
        {aiAccounts.map((a) => (
          <ListRow
            key={a.id}
            leading={<ConnectorLogo id={`ai-${a.provider}`} name={aiAccountName(a)} size={32} />}
            title={aiAccountName(a)}
            subtitle={a.status === 'failing' ? failingText(a.statusReason) : undefined}
            trailing={a.status === 'failing' ? <Text className="text-footnote font-medium text-no">Revisar</Text> : undefined}
            chevron
            onPress={() => router.push(`/empresa/conexiones/ia/${a.provider}?id=${a.id}` as never)}
          />
        ))}
        <ListRow
          testID="open-connections"
          leading={<RowIcon icon={LinkSimple} />}
          title="Conexiones"
          subtitle={connections.loaded && aiAccounts.length === 0 ? 'Aún no hay ninguna cuenta de IA' : 'Tu IA, tus cuentas y tus claves'}
          chevron
          onPress={() => router.push('/empresa/conexiones')}
        />
      </ListSection>

      {/* The organisation's keys, as Conexiones › Claves lists them; the first few here, all of them there. */}
      {keys.length > 0 ? (
        <ListSection header="Claves" footer={secrets.error ?? undefined}>
          {keys.slice(0, KEYS_SHOWN).map((k) => (
            <KeyListRow key={k.name} row={k} chevron onPress={() => router.push(`/empresa/conexiones/clave?name=${encodeURIComponent(k.name)}` as never)} />
          ))}
          {keys.length > KEYS_SHOWN ? (
            <ListRow testID="open-keys" title={`Ver las ${keys.length} claves`} chevron onPress={() => router.push('/empresa/conexiones')} />
          ) : null}
        </ListSection>
      ) : null}

      <ListSection header="Personas">
        {members.map((m) => (
          <ListRow
            key={m.userId}
            leading={<Avatar name={m.displayName} id={m.userId} size={32} />}
            title={m.userId === session?.user.id ? `${m.displayName} (tú)` : m.displayName}
            value={m.role === 'owner' ? 'Propietario' : undefined}
          />
        ))}
        {/* Nobody is invited to a personal space (welcome-and-spaces.md): the database refuses it too. */}
        {owner && active.kind === 'company' ? <ListRow leading={<RowIcon icon={UserPlus} />} title="Invitar a alguien" chevron onPress={() => router.push('/invitar')} /> : null}
      </ListSection>

      <ListSection>
        <ListRow
          testID="open-memory"
          leading={<RowIcon icon={Brain} />}
          title="Memoria de la empresa"
          subtitle={`Lo que ${MAIN_AGENT_NAME} ha guardado`}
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
      </ListSection>

      <ListSection footer={session?.user.email ? `Has entrado como ${session.user.email}` : undefined}>
        {/* A company's owner changes its name and logo; a personal space has neither. */}
        {owner && active.kind === 'company' ? (
          <ListRow testID="edit-org" leading={<RowIcon icon={PencilSimple} />} title="Nombre y logo" chevron onPress={() => router.push('/empresa/editar')} />
        ) : null}
        <ListRow testID="open-account" leading={<RowIcon icon={User} />} title="Tu cuenta" subtitle="Tu foto, notificaciones, WhatsApp e Instagram" chevron onPress={() => router.push('/empresa/cuenta')} />
        <ListRow
          leading={<RowIcon icon={Buildings} />}
          title={others ? 'Cambiar de espacio' : 'Otra empresa'}
          subtitle={others ? undefined : 'Crear una o unirte a otra'}
          chevron
          onPress={() => router.push('/organizaciones')}
        />
        <ListRow leading={<RowIcon icon={SignOut} tone="danger" />} title="Cerrar sesión" tone="danger" onPress={() => void signOut()} />
      </ListSection>
      <View className="h-2" />
    </ScrollView>
  );
}
