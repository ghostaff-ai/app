import { autonomyLine, describeError, followsAgent } from '@ghostaff/shared';
import type { AgentAccess, AgentAutonomy } from '@ghostaff/shared';
import { agentJob, deleteAgent, isMainAgent, listAgentAccess, listAgentAutonomy, listAgentRules, setAgentFillsSpare } from '@ghostaff/shared/services';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Avatar } from '@/components/chat/Avatar';
import { Bell, Brain, Clock, ChatCircleDots, Eye, FileText, FolderSimple, Lightning, LinkSimple, PaintBrush, Plus, Prohibit, SealCheck, Target, User } from '@/components/icons';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, RowIcon } from '@/components/ui';
import { RUNS, seenLine, toolsLine, whenLine } from '@/lib/agentSheet';
import { useAuth } from '@/lib/auth/AuthContext';
import { peekCache } from '@/lib/cache';
import { useAdjustAgent } from '@/lib/hooks/useAdjustAgent';
import { useAgent } from '@/lib/hooks/useAgents';
import { useChatMembers, useMembers, useMyLevels } from '@/lib/hooks/useChat';
import { usePushSettings } from '@/lib/hooks/usePushSettings';
import { useRoutines } from '@/lib/hooks/useRoutines';
import { useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { helpersOf } from '@/lib/team/filters';
import { AgentFace } from '@/components/ghost/AgentFace';
import { wallpaperName } from '@/lib/wallpapers';
import { setWallpaper, useWallpaper } from '@/lib/wallpaperStore';

// An agent's sheet, the one screen about it, opened by tapping its chat's header (agent-sheet.md,
// Álvaro 2026-12-12): its ghost and job, then everything about how it is set, each line with
// its value so it reads without opening anything. Who it answers to (one person, who gets everything it says, or an
// agent whose helper it is, agents-under-agents.md), who is under it («A su cargo»), when it works (its own timetable and its scheduled
// tasks), who may see it, what it works with, how much it decides alone, its instructions, and how it runs. An owner opens each line to change it;
// the main agent can propose the same changes (rule 6), and «Ajustar con …» opens the conversation where they talk it over (agent-builder.md). Then what it keeps (its goals and lists, on
// agente/[id].tsx; on a desktop they stand beside the chat instead; its memory, its chat's files and background), whether
// it tells the person what it says (on by default only when it answers to them, switched right here), who
// is in its chat and how each takes part, as in a WhatsApp group's info (everyone who sees the agent sees
// them), extra runs and removing it, which deletes its chat too (two taps, so not by accident). Under its job, an owner
// changes how its ghost looks (agente/[id]/aspecto.tsx); the picture here stays its ghost's for now.
// `?thread=<chat>` is its chat, for the files; without it that row isn't there.

export default function AjustesDelAgente() {
  const { id, thread } = useLocalSearchParams<{ id: string; thread?: string }>();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { agent, team, error: teamError, change, reload: reloadTeam } = useAgent(id, active?.id ?? null);
  // Its organisation: the one on screen until the agent says otherwise, so everything is read at the same time.
  const orgId = agent?.orgId ?? active?.id ?? null;
  const people = useMembers(orgId);
  const reloadPeople = people.reload;
  // Null until read: a line whose facts are unknown says so, never a value that may be false.
  const members = people.ready && people.members.length ? people.members : null;
  const tasks = useRoutines(orgId, id ?? null);
  const routines = tasks.items.length || peekCache(`routines:${orgId}:${id}`) !== undefined ? tasks.items : null;
  const [access, setAccess] = useState<AgentAccess[] | 'failed' | null>(null);
  const [autonomy, setAutonomy] = useState<{ orgId: string; kinds: AgentAutonomy[]; rules: number } | 'failed' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { levels, reload: reloadLevels } = useMyLevels(active?.id ?? null);
  const { session } = useAuth();
  const me = session?.user.id ?? null;
  const chat = useChatMembers(id ?? null);
  const reloadChat = chat.reload;
  const push = usePushSettings();
  const adjust = useAdjustAgent(id ?? null);
  const { wallpaper, own: ownWallpaper } = useWallpaper(id);
  const owner = active?.role === 'owner' && !!agent && active.id === agent.orgId;

  // Each of these reads by itself as the screen opens; coming back to it reads them again (useRoutines does its own).
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) {
        setError(null);
        void reloadLevels();
        void reloadChat();
        void reloadTeam();
        void reloadPeople();
      }
      opened.current = true;
    }, [reloadLevels, reloadChat, reloadTeam, reloadPeople]),
  );
  // How much it decides alone, and the rules an owner signed for it: anyone who sees it reads them. Its own line, if it fails.
  useFocusEffect(
    useCallback(() => {
      if (!id || !orgId) return;
      // A late answer about another agent is dropped.
      let current = true;
      Promise.all([listAgentAutonomy(supabase, orgId), listAgentRules(supabase, orgId)])
        .then(([all, rules]) => current && setAutonomy({ orgId, kinds: all.filter((k) => k.agentId === id), rules: rules.filter((r) => r.agentId === id).length }))
        .catch(() => current && setAutonomy('failed'));
      return () => {
        current = false;
      };
    }, [id, orgId]),
  );
  // Who may see it is the owners' to read (list_agent_access refuses anyone else).
  useFocusEffect(
    useCallback(() => {
      if (!owner || !id) return;
      let current = true;
      listAgentAccess(supabase, id)
        .then((list) => current && setAccess(list))
        .catch(() => current && setAccess('failed'));
      return () => {
        current = false;
      };
    }, [owner, id]),
  );

  if (agent === undefined) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={teamError ?? undefined} />;
  const level = levels[agent.id];
  const teamFailed = !team && !!teamError;
  const boss = agent.reportsToAgent ? (team?.find((a) => a.id === agent.reportsToAgent) ?? null) : null;
  const reportsTo = boss ? boss.name : agent.reportsTo && members ? (members.find((m) => m.userId === agent.reportsTo)?.displayName ?? null) : null;
  const helpers = team ? helpersOf(agent.id, team) : [];
  // A job agent has no turn of its own in a chat, so nobody can be put under it (set_agent_reports_to_agent).
  const canLead = owner && agent.runner !== 'ordago_job';
  // The main agent is adjusted in its own chat, and a job agent where it runs (adjust_agent).
  const canAdjust = owner && !agent.isMain && agent.runner !== 'ordago_job';
  const mainName = team?.find(isMainAgent)?.name ?? 'Dirección';
  const unknown = 'No se ha podido leer';
  const canTalk = level === 'talk' && agent.runner !== 'ordago_job';
  const onRunner = agent.runner === 'ghostaff' || agent.isMain;
  const hears = push.settings ? followsAgent(push.settings, agent, me) : false;

  const toggleFills = async (on: boolean) => {
    setError(null);
    try {
      await change(agent.id, { fillsSpare: on }, () => setAgentFillsSpare(supabase, agent.id, on));
    } catch (e) {
      setError(describeError(e).text);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAgent(supabase, agent.id);
      // Its chat's background goes with it; left behind, it would only take room.
      if (ownWallpaper) void setWallpaper(agent.id, null).catch(() => undefined);
      // Its page and chat are gone too: back to Equipo, not to them.
      router.dismissTo('/');
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12">
      <Stack.Screen options={{ title: '' }} />
      <View testID="agent-sheet" className="items-center">
        <AgentFace ghost={agent.ghost} appearance={agent.appearance} size={96} />
        <Text accessibilityRole="header" className="mt-3 font-display text-title2 text-ink">
          {agent.name}
        </Text>
        <Text className="mt-1 text-center text-base text-muted">{agentJob(agent)}</Text>
        {owner ? (
          // How its ghost looks (ghost-creator.md): quiet, one tap away, never in the way of the work.
          <Pressable
            testID="agent-appearance"
            accessibilityRole="button"
            onPress={() => router.push(`/agente/${agent.id}/aspecto`)}
            hitSlop={6}
            className="mt-1 min-h-11 justify-center px-3 active:opacity-60"
          >
            <Text className="text-[15px] font-medium text-accent">Cambiar su aspecto</Text>
          </Pressable>
        ) : null}
      </View>

      <ListSection
        footer={
          boss
            ? `Lo que ${agent.name} necesite le llega primero a ${boss.name}, que lo resuelve o se lo pasa a su persona.`
            : reportsTo
              ? `A ${reportsTo} le llega todo lo que ${agent.name} dice en su chat, aunque no lo abra.`
              : undefined
        }
      >
        <ListRow
          testID="agent-reports-to"
          leading={<RowIcon icon={User} />}
          title="Responde ante"
          subtitle={members === null || (agent.reportsToAgent && !team) ? (people.error || teamFailed ? unknown : null) : (reportsTo ?? 'Nadie todavía')}
          chevron={owner}
          href={owner ? `/responsable/${agent.id}` : undefined}
        />
        <ListRow
          testID="agent-routines"
          leading={<RowIcon icon={Clock} />}
          title="Cuándo trabaja"
          subtitle={routines === null ? (tasks.error ? unknown : null) : whenLine(agent, routines)}
          chevron={canTalk}
          // An owner of an agent with its own timetable changes it first; its scheduled tasks are a row there.
          href={canTalk ? (owner && onRunner ? `/horario/${agent.id}` : `/tareas-programadas/${agent.id}`) : undefined}
        />
        {owner ? (
          <ListRow
            testID="agent-access"
            leading={<RowIcon icon={Eye} />}
            title="Quién lo ve"
            subtitle={access === 'failed' ? unknown : access ? seenLine(access) : null}
            chevron
            href={`/acceso/${agent.id}`}
          />
        ) : null}
        <ListRow
          testID="agent-tools"
          leading={<RowIcon icon={LinkSimple} />}
          title="Herramientas"
          subtitle={toolsLine(agent)}
          chevron={owner}
          href={owner ? `/herramientas/${agent.id}` : undefined}
        />
        <ListRow
          testID="agent-autonomy"
          leading={<RowIcon icon={SealCheck} />}
          title="Qué decide solo"
          subtitle={autonomy === 'failed' ? unknown : autonomy?.orgId === agent.orgId ? autonomyLine(autonomy.kinds, autonomy.rules) : null}
          chevron
          href={`/autonomia/${agent.id}`}
        />
        <ListRow
          testID="agent-instructions"
          leading={<RowIcon icon={FileText} />}
          title="Instrucciones"
          subtitle="Qué hace, qué hace solo y qué te pregunta"
          chevron
          href={`/agente/${agent.id}/instrucciones`}
        />
        <ListRow leading={<RowIcon icon={Lightning} />} title="Cómo trabaja" subtitle={agent.isMain ? `${RUNS.chat}; para lo que pide más, en su propio ordenador` : RUNS[agent.runner]} />
      </ListSection>

      {canAdjust ? (
        <ListSection footer={`Le cuentas qué quieres que cambie y ${mainName} te propone cómo queda. Nada cambia hasta que lo apruebas.`}>
          <ListRow
            testID="agent-adjust"
            leading={<RowIcon icon={ChatCircleDots} />}
            title={`Ajustar con ${mainName}`}
            chevron
            onPress={() => void adjust.open()}
          />
        </ListSection>
      ) : null}
      <ErrorText>{adjust.error}</ErrorText>

      {helpers.length || canLead ? (
        <ListSection
          header="A su cargo"
          footer={
            teamFailed
              ? `No se ha podido leer quién está a cargo de ${agent.name}.`
              : helpers.length
                ? `Lo que necesiten le llega primero a ${agent.name}. No salen en Equipo, solo aquí.`
                : undefined
          }
        >
          {helpers.map((h) => (
            <ListRow
              key={h.id}
              testID={`agent-helper-${h.id}`}
              leading={<AgentFace ghost={h.ghost} appearance={h.appearance} size={28} />}
              title={h.name}
              subtitle={agentJob(h)}
              chevron
              href={`/chat/${h.id}`}
            />
          ))}
          {canLead ? (
            <ListRow
              testID="agent-add-helper"
              leading={<RowIcon icon={Plus} />}
              title="Poner a alguien a su cargo"
              chevron
              href={`/a-su-cargo/${agent.id}`}
            />
          ) : null}
        </ListSection>
      ) : null}

      <ListSection>
        {desktop ? null : (
          <ListRow
            testID="agent-desk"
            leading={<RowIcon icon={Target} />}
            title="Widgets"
            subtitle={`Cómo va ${agent.name}. También deslizando su chat a la derecha`}
            chevron
            // Back to its chat, on its other side, rather than a second one on top.
            onPress={() => router.dismissTo(`/chat/${agent.id}?ver=widgets`)}
          />
        )}
        {agent.runner === 'chat' ? (
          // What it keeps for itself, for whoever may see it (agent-context.md PR 2, decision 7).
          <ListRow
            testID="agent-memory"
            leading={<RowIcon icon={Brain} />}
            title="Memoria"
            subtitle={`Lo que ${agent.name} recuerda para hacer su trabajo`}
            chevron
            href={`/agente/${agent.id}/memoria`}
          />
        ) : null}
        {thread ? (
          <ListRow
            testID="agent-files"
            leading={<RowIcon icon={FolderSimple} />}
            title="Archivos"
            subtitle="Fotos y documentos de su chat"
            chevron
            href={`/archivos?thread=${thread}`}
          />
        ) : null}
        <ListRow
          testID="agent-wallpaper"
          leading={<RowIcon icon={PaintBrush} />}
          title="Fondo de este chat"
          subtitle={ownWallpaper ? wallpaperName(wallpaper) : 'El de todos los chats'}
          chevron
          href={`/fondo?chat=${agent.id}`}
        />
        {/* The person's own pushes from this agent (decision-notifications.md, «Settings»), for whoever sees it:
            the switch says whether it tells them what it says; the row opens the finer switches. */}
        <ListRow
          testID="agent-notifications"
          leading={<RowIcon icon={Bell} />}
          title="Avisarme"
          subtitle={
            push.settings === null
              ? push.error
                ? unknown
                : null
              : hears
                ? `De todo lo que ${agent.name} dice en su chat`
                : `Solo de lo que ${agent.name} te contesta a ti`
          }
          href={`/agente/${agent.id}/notificaciones`}
          accessibilityHint="Abre qué avisos te llegan de este agente"
          controls={
            push.settings ? (
              <Switch
                testID="agent-follow"
                accessibilityLabel={`Avisarme de todo lo que dice ${agent.name}`}
                value={hears}
                onValueChange={(on) => void push.setFollow(agent, on)}
              />
            ) : null
          }
        />
      </ListSection>

      {chat.error ? (
        <ErrorText>{chat.error}</ErrorText>
      ) : chat.members.length ? (
        <ListSection
          header="En su chat"
          footer={`${agent.name} contesta a todo lo que se escribe en su chat. Si mencionas a otro agente con @, también contesta ahí, si puedes hablar con él.`}
        >
          {chat.members.map((m) => (
            <ListRow
              key={m.userId}
              testID={`agent-member-${m.userId}`}
              leading={<Avatar name={m.displayName} id={m.userId} size={32} />}
              title={m.userId === me ? `${m.displayName} (tú)` : m.displayName}
              subtitle={m.role === 'owner' ? 'Propietario · escribe' : m.level === 'talk' ? 'Escribe' : 'Solo lee'}
            />
          ))}
        </ListSection>
      ) : null}

      {owner && (onRunner || !agent.isMain) ? (
        <ListSection>
          {onRunner ? (
            <ListRow
              title="Aprovechar el crédito que sobra"
              subtitle="Turnos extra cuando la suscripción va por debajo de lo que toca esta semana"
              trailing={
                <Switch
                  testID="agent-fills-spare"
                  accessibilityLabel={`${agent.name} aprovecha el crédito que sobra`}
                  value={agent.fillsSpare}
                  onValueChange={(on) => void toggleFills(on)}
                />
              }
            />
          ) : null}
          {agent.isMain ? null : (
            <ListRow
              leading={<RowIcon icon={Prohibit} tone="danger" />}
              title={confirming ? 'Cancelar' : 'Quitar del equipo'}
              tone={confirming ? 'default' : 'danger'}
              onPress={() => setConfirming((v) => !v)}
            />
          )}
        </ListSection>
      ) : null}
      {owner && !agent.isMain && confirming ? (
        <View className="mt-3">
          <Text className="mb-3 text-center text-footnote text-muted">Se borra también su chat, para todos.</Text>
          <Button label={`Sí, quitar a ${agent.name}`} variant="danger" busy={busy} onPress={() => void remove()} />
        </View>
      ) : null}
      {!owner ? <Text className="mt-6 px-1 text-center text-footnote text-muted">Lo cambia quien es propietario de la empresa, o Dirección con su permiso.</Text> : null}
      <ErrorText>{error ?? teamError ?? people.error ?? tasks.error ?? (push.settings ? push.error : null)}</ErrorText>
    </ScrollView>
  );
}
