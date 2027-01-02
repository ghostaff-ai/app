import { agentPushSummary, programBellOn, pushSwitchOn, PUSH_KIND_NAMES } from '@ghostaff/shared';
import { useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth/AuthContext';
import { ErrorText, ListRow, ListSection, Loading, Notice, ScreenTitle } from '@/components/ui';
import { PushPage, PushSwitchRow } from '@/components/push/PushPage';
import { useAgents } from '@/lib/hooks/useAgents';
import { silencedFor } from '@/lib/chat';
import { usePrograms } from '@/lib/hooks/usePrograms';
import { usePushSettings } from '@/lib/hooks/usePushSettings';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// One space's pushes, from Notificaciones: the space as a whole, its daily summary and General (a company's
// only: in a personal space nobody else writes there), and each agent the person sees, which opens to
// its switches. An agent tells the person what it says only when it answers to them, unless they choose
// otherwise (agent-sheet.md); an answer to their own question always reaches them. Then each programme's bell, the
// same as on its page (escuchar.md, decision 9).

export default function NotificacionesDeUnEspacio() {
  const { org: orgId } = useLocalSearchParams<{ org: string }>();
  const { organizations } = useActiveOrg();
  const org = organizations.find((o) => o.id === orgId) ?? null;
  const { settings, error, setSwitch, setBell } = usePushSettings();
  const { session } = useAuth();
  const { items: agents, loading, error: agentsError } = useAgents(org?.id ?? null);
  const { programs } = usePrograms(org?.id ?? null);

  if (!org) return <Notice title="No encontramos este espacio" />;
  if (!settings) return <Loading />;
  const on = (kind: 'all' | 'daily' | 'general') => pushSwitchOn(settings, org.id, null, kind);
  // General silenced from Equipo, by holding its card: its switch stays on, but nothing comes until then.
  const generalSilenced = org.kind === 'company' ? (settings.chatMutes ?? []).find((m) => m.orgId === org.id && m.agentId === null) : undefined;

  return (
    <PushPage>
      <ScreenTitle subtitle="Notificaciones">{org.name}</ScreenTitle>
      <ListSection footer={on('all') ? undefined : `No te llega nada de ${org.name}.`}>
        <PushSwitchRow testID="push-org-all" title={PUSH_KIND_NAMES.all} on={on('all')} onChange={(next) => void setSwitch({ orgId: org.id, agentId: null, kind: 'all', on: next })} />
      </ListSection>
      {on('all') ? (
        <>
          <ListSection
            footer={
              generalSilenced
                ? `Has silenciado el chat General ${silencedFor(generalSilenced.until)}: no te llega nada de él. Mantén pulsada su tarjeta en Equipo para quitarlo.`
                : undefined
            }
          >
            <PushSwitchRow
              testID="push-org-daily"
              title={PUSH_KIND_NAMES.daily}
              subtitle="Cuántas te esperan, una vez al día"
              on={on('daily')}
              onChange={(next) => void setSwitch({ orgId: org.id, agentId: null, kind: 'daily', on: next })}
            />
            {org.kind === 'company' ? (
              <PushSwitchRow
                testID="push-org-general"
                title={PUSH_KIND_NAMES.general}
                subtitle="Lo que escribe el equipo, y lo que te contestan allí"
                on={on('general')}
                onChange={(next) => void setSwitch({ orgId: org.id, agentId: null, kind: 'general', on: next })}
              />
            ) : null}
          </ListSection>
          {loading && agents.length === 0 ? null : (
            <ListSection header="Agentes" footer={agentsError ?? 'Te avisan los que responden ante ti. Los demás, solo cuando te contestan, salvo que los actives.'}>
              {agents.map((a) => (
                <ListRow
                  key={a.id}
                  testID={`push-agent-${a.name}`}
                  title={a.name}
                  value={agentPushSummary(settings, a, session?.user.id ?? null)}
                  chevron
                  href={`/agente/${a.id}/notificaciones`}
                />
              ))}
            </ListSection>
          )}
          {programs.length > 0 ? (
            <ListSection header="Programas" footer="Te avisamos cuando sale un episodio nuevo.">
              {programs.map((p) => (
                <PushSwitchRow key={p.id} testID={`push-program-${p.id}`} title={p.name} on={programBellOn(settings, p.id)} onChange={(next) => void setBell(p.id, next)} />
              ))}
            </ListSection>
          ) : null}
        </>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </PushPage>
  );
}
