import { type AgentAutonomy, AUTONOMY_NAMES, type AutonomyLevel, describeError, HIGH_STAKES_WAITS } from '@ghostaff/shared';
import { type AgentRule, endAgentRule, listAgentAutonomy, listAgentRules, setAgentAutonomy } from '@ghostaff/shared/services';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { shortDate, todayIso } from '@/lib/format';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { useAgent } from '@/lib/hooks/useAgents';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// How much one agent decides alone (approvals-and-autonomy.md PR 2), from its sheet: each kind of thing it
// leaves to a person, one of its trays or a class of decision it asks, with its level. An owner changes it
// here with the same service function the main agent's settings_agent_autonomy calls (rule 6); everyone
// else who sees the agent reads it. A pick shows at once and goes back if the database refuses it.
// The picks of one kind are saved one after another, so the database keeps the last one picked; a refused one
// goes back to what was last saved, and says why under its own kind.
// Above them, the standing rules an owner signed for it (company-runs-between-answers.md, slice 2), in the words they
// signed: an owner ends one here, in two taps, and the agent asks again.

const CHOICES: { level: AutonomyLevel | null; title: string; subtitle?: string }[] = [
  { level: null, title: 'Sin elegir', subtitle: 'Como digan sus instrucciones' },
  { level: 'asks', title: AUTONOMY_NAMES.asks },
  { level: 'veto', title: AUTONOMY_NAMES.veto },
  { level: 'alone', title: AUTONOMY_NAMES.alone },
];

/** What a kind is called: the agent's title, with the name in its files when it says something else. */
function heading(k: AgentAutonomy): string {
  const name = k.kind.slice(k.kind.indexOf(':') + 1);
  const title = k.title.replace(/\s+/g, ' ').trim();
  if (!k.kind.startsWith('tray:')) return `Decisiones de tipo «${name}»`;
  return title.toLocaleLowerCase('es') === name ? `Bandeja «${title}»` : `Bandeja «${title}» (${name})`;
}

export default function Autonomia() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const { agent, error: unread } = useAgent(id, active?.id ?? null);
  // Read at the same time as the agent, from the organisation on screen; again only if the agent is another's.
  const orgId = agent?.orgId ?? active?.id ?? null;
  const [readOrg, setReadOrg] = useState<string | null>(null);
  const [kinds, setKinds] = useState<AgentAutonomy[] | null>(null);
  const [rules, setRules] = useState<AgentRule[]>([]);
  // The rule asked about before it ends; those on their way out, already off the screen; why one could not be ended.
  const [ending, setEnding] = useState<string | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [notEnded, setNotEnded] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ kind: string; text: string } | null>(null);
  // Per kind: the latest pick (a refused save goes back only if nobody picked it again meanwhile), the level
  // the database last took, and the save in flight, which the next one waits for.
  const latest = useRef(new Map<string, number>());
  const saved = useRef(new Map<string, AutonomyLevel | null>());
  const saving = useRef(new Map<string, Promise<void>>());

  useEffect(() => {
    if (!id || !orgId) return;
    let current = true;
    setReadOrg(null);
    setKinds(null);
    setError(null);
    Promise.all([listAgentAutonomy(supabase, orgId), listAgentRules(supabase, orgId)])
      .then(([all, signed]) => {
        if (!current) return;
        const mine = all.filter((k) => k.agentId === id);
        setRules(signed.filter((r) => r.agentId === id));
        saved.current = new Map(mine.map((k) => [k.kind, k.level]));
        setKinds(mine);
      })
      .catch((e) => current && setError(describeError(e).text))
      .finally(() => current && setReadOrg(orgId));
    return () => {
      current = false;
    };
  }, [id, orgId]);

  if (agent === undefined || (agent && readOrg !== agent.orgId)) return <Loading />;
  if (!agent || !kinds) return <Notice title="No hemos podido abrir esto" body={error ?? unread ?? undefined} />;
  // Whoever set_agent_autonomy lets choose: an owner of the agent's company.
  const owner = active?.role === 'owner' && active.id === agent.orgId;

  const pick = (k: AgentAutonomy, level: AutonomyLevel | null) => {
    const mine = (latest.current.get(k.kind) ?? 0) + 1;
    latest.current.set(k.kind, mine);
    const put = (to: AutonomyLevel | null) => setKinds((all) => (all ?? []).map((x) => (x.kind === k.kind ? { ...x, level: to } : x)));
    put(level);
    setRefused(null);
    const save = (saving.current.get(k.kind) ?? Promise.resolve()).then(async () => {
      try {
        await setAgentAutonomy(supabase, agent.id, k.kind, level);
        saved.current.set(k.kind, level);
        // One taken back that the agent no longer has leaves the list.
        if (!k.current && level === null) setKinds((all) => (all ?? []).filter((x) => x.kind !== k.kind));
      } catch (e) {
        if (latest.current.get(k.kind) !== mine) return;
        put(saved.current.get(k.kind) ?? null);
        setRefused({ kind: k.kind, text: `No se ha guardado. ${describeError(e).text}` });
      }
    });
    saving.current.set(k.kind, save);
    return save;
  };

  // Gone at once; refused, it comes back where it was and says why, unless it had already ended (Dirección ends them too).
  const end = async ({ decisionId }: AgentRule) => {
    setEnding(null);
    setNotEnded(({ [decisionId]: _, ...others }) => others);
    setGone((g) => new Set(g).add(decisionId));
    try {
      await endAgentRule(supabase, decisionId);
    } catch (e) {
      const inForce = await listAgentRules(supabase, agent.orgId).catch(() => null);
      if (inForce && !inForce.some((x) => x.decisionId === decisionId)) return;
      setNotEnded((all) => ({ ...all, [decisionId]: `No se ha terminado. ${describeError(e).text}` }));
      setGone((g) => new Set([...g].filter((x) => x !== decisionId)));
    }
  };
  const signed = rules.filter((r) => !gone.has(r.decisionId));

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16">
      <Stack.Screen options={{ title: 'Qué decide solo' }} />
      {signed.map((r, i) => (
        <View key={r.decisionId} testID={`rule-${r.decisionId}`}>
          <ListSection header={i === 0 ? 'Reglas firmadas' : undefined}>
            {/* Whole, however long: a row's title is one line. */}
            <View className="px-4 py-3">
              <Text className="text-base text-ink" selectable>
                {r.text}
              </Text>
              <Text className="mt-0.5 text-footnote text-muted">{`${r.signedBy ? `La firmó ${r.signedBy}` : 'Firmada'} el ${shortDate(todayIso(new Date(r.signedAt)))}`}</Text>
            </View>
            {owner ? (
              <ListRow
                testID={`rule-end-${r.decisionId}`}
                title={ending === r.decisionId ? 'Cancelar' : 'Terminar la regla'}
                tone={ending === r.decisionId ? 'default' : 'danger'}
                onPress={() => setEnding((x) => (x === r.decisionId ? null : r.decisionId))}
              />
            ) : null}
          </ListSection>
          {ending === r.decisionId ? (
            <View className="mt-3">
              <Text className="mb-3 text-center text-footnote text-muted">{`${agent.name} volverá a preguntar.`}</Text>
              <Button testID={`rule-end-confirm-${r.decisionId}`} label="Sí, terminar la regla" variant="danger" onPress={() => void end(r)} />
            </View>
          ) : null}
          <ErrorText>{notEnded[r.decisionId]}</ErrorText>
        </View>
      ))}
      {kinds.length === 0 && !signed.length ? (
        <Text className="mt-6 px-1 text-center text-base text-muted">
          {`${agent.name} aún no deja nada para una persona. Aquí aparecerán sus bandejas y los tipos de decisión que pide, para elegir cuánto decide solo en cada uno.`}
        </Text>
      ) : null}
      {kinds.map((k) => (
        <View key={k.kind} testID={`autonomy-section-${k.kind}`}>
          <ListSection choice={owner && k.current ? `Cuánto decide solo: ${heading(k)}` : undefined} header={heading(k)} footer={k.current ? undefined : `${agent.name} ya no la tiene. Si vuelve a tenerla, empieza sin elegir.`}>
            {owner && k.current ? (
              CHOICES.map((c) => (
                <ListRow
                  key={c.title}
                  testID={`autonomy-${k.kind}-${c.level ?? 'unset'}`}
                  title={c.title}
                  subtitle={c.subtitle}
                  checked={k.level === c.level}
                  onPress={() => void pick(k, c.level)}
                />
              ))
            ) : (
              <ListRow
                testID={`autonomy-${k.kind}`}
                title={k.level ? AUTONOMY_NAMES[k.level] : 'Sin elegir'}
                subtitle={k.level ? null : 'Como digan sus instrucciones'}
              />
            )}
            {owner && !k.current && k.level ? (
              <ListRow testID={`autonomy-${k.kind}-unset`} title="Quitar lo elegido" onPress={() => void pick(k, null)} />
            ) : null}
          </ListSection>
          <ErrorText>{refused?.kind === k.kind ? refused.text : null}</ErrorText>
        </View>
      ))}
      <Text className="mt-6 px-1 text-center text-footnote text-muted">
        {`${HIGH_STAKES_WAITS} ${agent.name} lo sabe desde su próximo turno.${owner ? '' : ' Lo cambia quien es propietario de la empresa, o Dirección con su permiso.'}`}
      </Text>
    </ScrollView>
  );
}
