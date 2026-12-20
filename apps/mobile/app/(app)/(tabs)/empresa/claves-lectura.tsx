import { type AnswerKey, type AnswerKeyScope, createAnswerKey, listAgentAvisos, listAnswerKeys, revokeAnswerKey, scopeText } from '@ghostaff/shared/services';
import { type AgentAviso, describeError } from '@ghostaff/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { CopyValueBlock } from '@/components/guide/GuideBlocks';
import { Button, Chip, ErrorText, Field, ListRow, ListSection, Loading, Notice, ScreenTitle } from '@/components/ui';
import { useAgents } from '@/lib/hooks/useAgents';
import { useTrays } from '@/lib/hooks/useTrays';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { useTabStackScreenTop } from '@/lib/tabs';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// «Claves para vuestros sistemas», from Conexiones, for owners (approvals-and-autonomy.md PR 1): a key a system of
// the company's own reads people's answers with (GET /answers: the decisions, or one agent's tray), fires an
// agent's aviso with (POST /avisos, ordago-notices-off-telegram.md), or puts an agent to work with (POST /events). It is shown once, when it is made; revoking it stops it at once.

const DECISIONS: AnswerKeyScope = { kind: 'decisions' };

export default function ClavesDeLectura() {
  const { active } = useActiveOrg();
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  const orgId = active?.id ?? null;
  const owner = active?.role === 'owner';
  const { trays } = useTrays(owner ? orgId : null);
  const { items: agents } = useAgents(owner ? orgId : null);
  const [keys, setKeys] = useState<AnswerKey[] | null>(null);
  const [avisos, setAvisos] = useState<AgentAviso[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Only the newest read for this organisation sets the list.
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!orgId || !owner) return;
    const mine = ++seq.current;
    try {
      const [list, named] = await Promise.all([listAnswerKeys(supabase, orgId), listAgentAvisos(supabase, { orgId })]);
      if (mine !== seq.current) return;
      setKeys(list);
      setAvisos(named);
      setError(null);
    } catch (e) {
      if (mine !== seq.current) return;
      setError(describeError(e).text);
      setKeys((k) => k ?? []);
    }
  }, [orgId, owner]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!active) return null;
  if (!owner) return <Notice title="Solo para propietarios" body="Estas claves las crea y las revoca quien es propietario de la empresa." />;
  if (keys === null) return <Loading />;

  type Option = { scope: AnswerKeyScope; label: string };
  const reads: Option[] = [
    { scope: DECISIONS, label: 'Decisiones' },
    ...trays.map((t) => ({ scope: { kind: 'tray', agentId: t.agentId, tray: t.name } as AnswerKeyScope, label: `${t.agent?.name ?? 'Agente'} · ${t.title}` })),
  ];
  const fires: Option[] = avisos.map((v) => ({
    scope: { kind: 'aviso', agentId: v.agentId, aviso: v.key },
    label: `${agents.find((a) => a.id === v.agentId)?.name ?? 'Agente'} · ${v.label}`,
  }));
  const wakes: Option[] = agents.filter((a) => a.runner === 'ghostaff').map((a) => ({ scope: { kind: 'wake', agentId: a.id }, label: a.name }));
  const options = [...reads, ...fires, ...wakes];
  const toggle = (s: AnswerKeyScope) => {
    const t = scopeText(s);
    setScope((now) => (now.includes(t) ? now.filter((x) => x !== t) : [...now, t]));
  };
  const labelOf = (s: AnswerKeyScope) => {
    const label = options.find((o) => scopeText(o.scope) === scopeText(s))?.label;
    if (s.kind === 'wake') return `Pone a trabajar a ${label ?? 'un agente'}`;
    return label ?? (s.kind === 'tray' ? s.tray : s.kind === 'aviso' ? s.aviso : 'Decisiones');
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const chosen = options.filter((o) => scope.includes(scopeText(o.scope))).map((o) => o.scope);
      const key = await createAnswerKey(supabase, active.id, name.trim(), chosen);
      setMade({ name: name.trim(), key });
      setName('');
      setScope([]);
      await load();
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (k: AnswerKey) => {
    setConfirming(null);
    setError(null);
    try {
      await revokeAnswerKey(supabase, k.id);
      await load();
    } catch (e) {
      setError(describeError(e).text);
    }
  };

  const live = keys.filter((k) => !k.revokedAt);
  const chips = (title: string, list: Option[]) => (
    <>
      <Text className="mt-5 text-footnote font-medium text-ink">{title}</Text>
      <View className="mt-2 flex-row flex-wrap gap-2">
        {list.map((o) => (
          <Chip
            key={scopeText(o.scope)}
            testID={`answer-key-scope-${scopeText(o.scope)}`}
            label={o.label}
            multiple
            on={scope.includes(scopeText(o.scope))}
            onPress={() => toggle(o.scope)}
          />
        ))}
      </View>
    </>
  );
  return (
    <KeyboardScroll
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
      <ScreenTitle subtitle="Para que un sistema vuestro sepa qué ha respondido una persona, avise en el chat de un agente cuando algo falla o le pase algo que mirar.">Claves para vuestros sistemas</ScreenTitle>

      {made ? (
        <View testID="answer-key-made" className="mt-2">
          <CopyValueBlock label={`Clave «${made.name}»`} value={made.key} />
          <Text className="mt-2 text-footnote text-muted">Cópiala ahora: no se vuelve a ver. Solo sirve para lo que has marcado.</Text>
          <View className="mt-3">
            <Button label="Hecho" variant="secondary" onPress={() => setMade(null)} />
          </View>
        </View>
      ) : null}

      {live.length > 0 ? (
        <ListSection header="Activas">
          {live.map((k) => (
            <ListRow
              key={k.id}
              testID={`answer-key-${k.name}`}
              title={k.name}
              subtitle={`${k.scope.map(labelOf).join(', ')}${k.lastUsedAt ? '' : ' · Sin usar todavía'}`}
              tone={confirming === k.id ? 'danger' : 'default'}
              value={confirming === k.id ? 'Toca otra vez' : 'Revocar'}
              onPress={() => (confirming === k.id ? void revoke(k) : setConfirming(k.id))}
              accessibilityHint="Dos toques: la clave deja de funcionar al momento"
            />
          ))}
        </ListSection>
      ) : null}

      <ListSection header="Nueva clave">
        <View className="px-4 pb-4">
          <Field testID="answer-key-name" label="Para qué sistema" placeholder="Por ejemplo, Publicador de reels" value={name} onChangeText={setName} maxLength={80} />
          {chips('Qué puede leer', reads)}
          {fires.length > 0 ? chips('Qué avisos puede mandar', fires) : null}
          {wakes.length > 0 ? chips('A qué agente puede poner a trabajar', wakes) : null}
          <View className="mt-5">
            <Button testID="answer-key-create" label="Crear clave" busy={busy} disabled={!name.trim() || scope.length === 0} onPress={() => void create()} />
          </View>
        </View>
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </KeyboardScroll>
  );
}
