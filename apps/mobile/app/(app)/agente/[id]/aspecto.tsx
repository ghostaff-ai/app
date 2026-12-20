import { APPEARANCE_SLOT_NAMES, APPEARANCE_SLOTS, type AgentAppearance, type AppearanceSlot, describeError, partsOfSlot, wornOf } from '@ghostaff/shared';
import type { Agent } from '@ghostaff/shared';
import { getAgent, setAgentAppearance } from '@ghostaff/shared/services';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { GhostViewer } from '@/components/ghost/GhostViewer';
import { Button, Chip, ErrorText, Loading, Notice } from '@/components/ui';
import { refreshAgents } from '@/lib/hooks/useAgents';
import { useGhostParts } from '@/lib/hooks/useGhostParts';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// How an agent's ghost looks (ghost-creator.md), opened from its sheet by an owner: the ghost live on top, dressed as
// chosen so far, and one short row of choices per slot below, each with «Nada» and its parts. «Guardar» keeps it
// (set_agent_appearance, owners only; the main agent can propose the same change, rule 6). An agent nobody dressed
// is drawn as its own ghost until then, and one that was dressed can go back to it. No colour, every part free
// (Álvaro, 2026-12-20). The parts are the database's list (useGhostParts), so a new one shows here with no new build;
// a stored part no longer on it is left off. Each part's model downloads when first picked, the ghost shown without
// it meanwhile; one that doesn't come is said under the ghost.

type Parts = AgentAppearance['parts'];

const sameParts = (a: Parts, b: Parts) => APPEARANCE_SLOTS.every((s) => a[s] === b[s]);

export default function Aspecto() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [parts, setParts] = useState<Parts>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const known = useGhostParts();
  // A late answer about another agent is dropped, and a save that ends after the person left doesn't go back again.
  const current = useRef(id);
  current.current = id;
  const shown = useRef(true);
  useEffect(
    () => () => {
      shown.current = false;
    },
    [],
  );

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const a = await getAgent(supabase, id);
      if (current.current !== id) return;
      setAgent(a);
      setParts(a?.appearance?.parts ?? {});
      setError(null);
    } catch (e) {
      if (current.current !== id) return;
      setError(describeError(e).text);
      setAgent((x) => x ?? null);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Only parts there are: what is shown, drawn and saved (the database refuses any other).
  const appearance = useMemo<AgentAppearance>(
    () => (known.parts.length ? { parts: Object.fromEntries(wornOf({ parts }, known.parts).map((w) => [w.slot, w.part.part])) } : { parts }),
    [parts, known.parts],
  );
  const worn = appearance.parts;

  if (agent === undefined) return <Loading />;
  if (!agent) return <Notice title="No encontramos este agente" body={error ?? undefined} />;
  const owner = active?.role === 'owner' && active.id === agent.orgId;
  if (!owner) return <Notice title="Lo cambia quien es propietario" body={`El aspecto de ${agent.name} lo elige quien es propietario de la empresa, o Dirección con su permiso.`} />;

  // Nobody dressed it: saving, even with nothing on, swaps its own ghost for the base one, so it is always a change.
  const changed = !agent.appearance || !sameParts(agent.appearance.parts, worn);

  const pick = (slot: AppearanceSlot, part: Parts[AppearanceSlot] | null) => {
    setError(null);
    setParts((p) => {
      const next = { ...p };
      if (part) next[slot] = part;
      else delete next[slot];
      return next;
    });
  };

  const save = async (to: AgentAppearance | null) => {
    setBusy(to ? 'save' : 'reset');
    setError(null);
    try {
      await setAgentAppearance(supabase, agent.id, to);
      // The agent's page under this one draws it from the team it read before: read again, so it shows the new look.
      // Saved already: a failed read only leaves the old look until the next one, so it is told, not thrown.
      refreshAgents(agent.orgId).catch((e) => console.warn('[aspecto] could not read the team again', e));
      if (shown.current) router.back();
    } catch (e) {
      setError(`No se ha guardado. ${describeError(e).text}`);
      setBusy(null);
    }
  };

  return (
    <ScrollView testID="agent-appearance-screen" className="flex-1 bg-surface" contentContainerClassName="pb-12">
      <Stack.Screen options={{ title: 'Su aspecto' }} />
      <View style={{ height: 300 }} accessible accessibilityLabel={`${agent.name}, como quedará`}>
        <GhostViewer ghost={agent.ghost} appearance={appearance} name={agent.name} onMissing={setMissing} />
      </View>
      <View className="px-5">
        <ErrorText>{missing}</ErrorText>
        {agent.appearance ? null : (
          <Text className="text-center text-footnote text-muted">Hasta que guardes, {agent.name} sigue con su fantasma de siempre.</Text>
        )}
        {known.parts.length ? (
          APPEARANCE_SLOTS.map((slot) => (
            <View key={slot} className="mt-5">
              <Text className="text-footnote font-medium text-ink">{APPEARANCE_SLOT_NAMES[slot]}</Text>
              <View accessibilityRole="radiogroup" accessibilityLabel={APPEARANCE_SLOT_NAMES[slot]} className="mt-2 flex-row flex-wrap gap-2">
                <Chip testID={`appearance-${slot}-none`} label="Nada" on={!worn[slot]} onPress={() => pick(slot, null)} />
                {partsOfSlot(known.parts, slot).map(({ part, name }) => (
                  <Chip key={part} testID={`appearance-${slot}-${part}`} label={name} on={worn[slot] === part} onPress={() => pick(slot, part)} />
                ))}
              </View>
            </View>
          ))
        ) : !known.loading && !known.error ? (
          <Text className="mt-5 text-center text-footnote text-muted">Todavía no hay partes que ponerle.</Text>
        ) : known.error && !known.loading ? (
          <View className="mt-5 items-center">
            <ErrorText>{`No hemos podido traer las partes. ${known.error}`}</ErrorText>
            <Button testID="appearance-parts-retry" label="Reintentar" variant="plain" size="small" onPress={() => void known.reload()} />
          </View>
        ) : (
          <Text className="mt-5 text-center text-footnote text-muted">Trayendo las partes…</Text>
        )}
        <View className="mt-8">
          <Button
            testID="appearance-save"
            label="Guardar"
            disabled={!changed || busy !== null || !known.parts.length}
            busy={busy === 'save'}
            onPress={() => void save(appearance)}
          />
        </View>
        <ErrorText>{error}</ErrorText>
        {agent.appearance ? (
          <View className="mt-3 flex-row justify-center">
            <Button
              testID="appearance-reset"
              label="Volver a su fantasma de siempre"
              variant="plain"
              size="small"
              disabled={busy !== null}
              busy={busy === 'reset'}
              onPress={() => void save(null)}
            />
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}
