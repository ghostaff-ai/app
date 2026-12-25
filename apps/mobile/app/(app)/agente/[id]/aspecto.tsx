import { APPEARANCE_SLOT_NAMES, APPEARANCE_SLOTS, type AgentAppearance, type AppearanceSlot, describeError, partsOfSlot, wornOf } from '@ghostaff/shared';
import type { Agent, GhostPart } from '@ghostaff/shared';
import { getAgent, setAgentAppearance } from '@ghostaff/shared/services';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GhostViewer } from '@/components/ghost/GhostViewer';
import { CaretLeft, CaretRight, DiceFive, Icon } from '@/components/icons';
import { Announced, Button, ErrorText, Loading, Notice } from '@/components/ui';
import { selection } from '@/lib/haptics';
import { refreshAgents } from '@/lib/hooks/useAgents';
import { useGhostParts } from '@/lib/hooks/useGhostParts';
import { useReducedMotion } from '@/lib/motion';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// How an agent's ghost looks (ghost-creator.md), opened from its sheet by an owner, like a game's character creator:
// «Al azar» on top, which dresses every slot at once with a different outfit, then the ghost live and big, dressed as
// chosen so far, with a pair of arrows at its head and another at its body that step that slot through «Nada» and its
// parts, both ways round. The names of the parts it wears are under it. «Guardar» keeps it (set_agent_appearance,
// owners only; the main agent can propose the same change, rule 6) and the ghost spins once before the screen closes.
// An agent nobody dressed is drawn as its own ghost until then, and one that was dressed can go back to it. No colour,
// every part free (Álvaro, 2026-12-20). The parts are the database's list (useGhostParts), in its order, so a new one shows here with no new build; a stored part no longer on
// it is left off. Each part's model downloads when first picked, the ghost shown without it meanwhile; one that
// doesn't come is said under the ghost.

type Parts = AgentAppearance['parts'];

const sameParts = (a: Parts, b: Parts) => APPEARANCE_SLOTS.every((s) => a[s] === b[s]);

const VIEWER_HEIGHT = 440;
// Closer than elsewhere: the ghost is what this screen is about.
const ZOOM = 1.25;
const ARROW_SIZE = 44;
// Where each slot sits in the viewer, from the top: at ZOOM the camera (camera.ts) shows the ghost from about 22 % to
// 78 % of the height, its eyes at a quarter and its chest just under two thirds.
const ARROW_AT: Record<AppearanceSlot, number> = { head: 0.23, body: 0.63 };
// How long the ghost spins once after «Guardar» before the screen closes (a full turn of GhostViewer's `spins`).
const SAVED_SPIN_MS = 1100;

/** The slot's part `step` places away from `now`, through «Nada» (undefined) and the slot's parts, wrapping round. */
function stepped(known: readonly GhostPart[], slot: AppearanceSlot, now: Parts[AppearanceSlot], step: 1 | -1): Parts[AppearanceSlot] {
  const ring = [undefined, ...partsOfSlot(known, slot).map((p) => p.part)];
  return ring[(ring.indexOf(now) + step + ring.length) % ring.length];
}

/** A part in every slot that has any, never «Nada», and never the outfit shown now while there is another to give. */
function randomOutfit(known: readonly GhostPart[], now: Parts): Parts {
  const rings = APPEARANCE_SLOTS.map((slot) => [slot, partsOfSlot(known, slot).map((p) => p.part)] as const).filter(([, ps]) => ps.length);
  const at = (n: number) => Math.floor(Math.random() * n);
  const next: Parts = Object.fromEntries(rings.map(([slot, ps]) => [slot, ps[at(ps.length)]]));
  if (sameParts(next, now)) {
    // The same again: move one slot that has another part to a different one.
    const free = rings.filter(([, ps]) => ps.length > 1);
    const moved = free[at(free.length)];
    if (moved) {
      const [slot, ps] = moved;
      next[slot] = ps[(ps.indexOf(next[slot] ?? '') + 1 + at(ps.length - 1)) % ps.length];
    }
  }
  return next;
}

/** One of a slot's arrows, over the viewer's edge at that slot's height. */
function Arrow({ slot, step, onPress }: { slot: AppearanceSlot; step: 1 | -1; onPress: () => void }) {
  const back = step < 0;
  return (
    <Pressable
      testID={`appearance-${slot}-${back ? 'prev' : 'next'}`}
      accessibilityRole="button"
      accessibilityLabel={`${APPEARANCE_SLOT_NAMES[slot]}: ${back ? 'anterior' : 'siguiente'}`}
      onPress={() => {
        selection();
        onPress();
      }}
      className="absolute items-center justify-center rounded-full bg-sunk active:opacity-70"
      style={{ top: VIEWER_HEIGHT * ARROW_AT[slot] - ARROW_SIZE / 2, width: ARROW_SIZE, height: ARROW_SIZE, [back ? 'left' : 'right']: 16 }}
    >
      <Icon icon={back ? CaretLeft : CaretRight} weight="bold" />
    </Pressable>
  );
}

export default function Aspecto() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  const [agent, setAgent] = useState<Agent | null | undefined>(undefined);
  const [parts, setParts] = useState<Parts>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  // Said aloud only once the person changes something, not on opening.
  const [touched, setTouched] = useState(false);
  const known = useGhostParts();
  const [spins, setSpins] = useState(0);
  const still = useReducedMotion();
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

  const dress = (next: Parts) => {
    setError(null);
    setTouched(true);
    setParts(next);
  };
  const step = (slot: AppearanceSlot, by: 1 | -1) => {
    const next = { ...worn, [slot]: stepped(known.parts, slot, worn[slot], by) };
    if (!next[slot]) delete next[slot];
    dress(next);
  };
  const shuffle = () => {
    selection();
    dress(randomOutfit(known.parts, worn));
  };
  const wearing = APPEARANCE_SLOTS.flatMap((slot) => known.parts.find((p) => p.slot === slot && p.part === worn[slot])?.name ?? []).join(' · ');
  const Wearing = touched ? Announced : Text;

  const save = async (to: AgentAppearance | null) => {
    setBusy(to ? 'save' : 'reset');
    setError(null);
    try {
      await setAgentAppearance(supabase, agent.id, to);
      // The agent's page under this one draws it from the team it read before: read again, so it shows the new look.
      // Saved already: a failed read only leaves the old look until the next one, so it is told, not thrown.
      refreshAgents(agent.orgId).catch((e) => console.warn('[aspecto] could not read the team again', e));
      if (!shown.current) return;
      if (to && !still) {
        setSpins((n) => n + 1);
        await new Promise((done) => setTimeout(done, SAVED_SPIN_MS));
        if (!shown.current) return;
      }
      router.back();
    } catch (e) {
      setError(`No se ha guardado. ${describeError(e).text}`);
      setBusy(null);
    }
  };

  return (
    <ScrollView testID="agent-appearance-screen" className="flex-1 bg-surface" contentContainerClassName="pb-12">
      <Stack.Screen options={{ title: 'Su aspecto' }} />
      {known.parts.length ? (
        <View className="mt-4 items-center">
          <Button testID="appearance-random" label="Al azar" icon={DiceFive} variant="secondary" size="small" onPress={shuffle} />
        </View>
      ) : null}
      <View style={{ height: VIEWER_HEIGHT }}>
        <View style={StyleSheet.absoluteFill} accessible accessibilityLabel={`${agent.name}, como quedará`}>
          <GhostViewer ghost={agent.ghost} appearance={appearance} name={agent.name} onMissing={setMissing} zoom={ZOOM} spins={spins} />
        </View>
        {known.parts.length
          ? APPEARANCE_SLOTS.flatMap((slot) => [
              <Arrow key={`${slot}-prev`} slot={slot} step={-1} onPress={() => step(slot, -1)} />,
              <Arrow key={`${slot}-next`} slot={slot} step={1} onPress={() => step(slot, 1)} />,
            ])
          : null}
      </View>
      <View className="px-5">
        <ErrorText>{missing}</ErrorText>
        {known.parts.length ? (
          <View className="items-center">
            {/* Its own line even when it wears nothing, so the buttons under it don't move. */}
            <View className="min-h-5">
              <Wearing testID="appearance-current" className="text-center text-footnote text-muted">
                {wearing}
              </Wearing>
            </View>
          </View>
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
