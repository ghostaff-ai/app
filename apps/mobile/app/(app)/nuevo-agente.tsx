import { describeError } from '@ghostaff/shared';
import { AGENT_DESCRIPTION_MAX, type Department, DEPARTMENTS } from '@ghostaff/shared';
import { createAgent } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { Button, Chips, ErrorText, Field } from '@/components/ui';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { DEPARTMENT_NAMES, GHOST_ORDER, GHOSTS, type GhostId } from '@/lib/team';

// An owner adds an agent to the team: picks its ghost, and the name and
// department follow from it, both changeable. «¿Qué hará?» is its job, which
// the agent is told and its card shows; left blank, it does its ghost's
// (agentJob). The ghost is only how it looks.

const nameToDepartment = Object.fromEntries(DEPARTMENTS.map((d) => [DEPARTMENT_NAMES[d], d])) as Record<string, Department>;

export default function NuevoAgente() {
  const { active } = useActiveOrg();
  const [ghost, setGhost] = useState<GhostId | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [department, setDepartment] = useState<Department | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!active) return null;

  const pick = (g: GhostId) => {
    // The name follows the ghost until the owner writes one of their own.
    if (!name.trim() || (ghost && name === GHOSTS[ghost].label)) setName(GHOSTS[g].label);
    setDepartment(GHOSTS[g].department);
    setGhost(g);
  };

  const save = async () => {
    if (!ghost || !department) return;
    setBusy(true);
    setError(null);
    try {
      await createAgent(supabase, { orgId: active.id, name, ghost, department, description });
      router.back();
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-6 pt-2 pb-16" keyboardShouldPersistTaps="handled">
      <Text className="mt-2 text-footnote font-semibold text-ink">Elige su fantasma</Text>
      <View className="mt-2 flex-row flex-wrap justify-between">
        {GHOST_ORDER.map((g) => {
          const on = g === ghost;
          return (
            <Pressable
              key={g}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={GHOSTS[g].label}
              onPress={() => pick(g)}
              className={`mb-3 w-[31%] items-center rounded-2xl border-2 bg-card p-2 ${on ? 'border-accent' : 'border-line'}`}
            >
              <Image source={GHOSTS[g].picture} style={{ width: 72, height: 72 }} resizeMode="contain" />
              <Text className="mt-1 text-caption text-ink">{GHOSTS[g].label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Field label="Nombre" placeholder="Por ejemplo, Lucía" maxLength={60} value={name} onChangeText={setName} />
      <Field
        testID="agent-description"
        label="¿Qué hará?"
        hint={ghost ? `Si lo dejas en blanco: ${GHOSTS[ghost].job}` : undefined}
        placeholder="Por ejemplo: recoge los pedidos de los restaurantes y prepara la lista del día"
        value={description}
        onChangeText={setDescription}
        multiline
        maxLength={AGENT_DESCRIPTION_MAX}
      />
      <Chips
        label="Departamento"
        options={DEPARTMENTS.map((d) => DEPARTMENT_NAMES[d])}
        value={department ? DEPARTMENT_NAMES[department] : null}
        onChange={(v) => setDepartment(v ? (nameToDepartment[v] ?? null) : null)}
      />
      <View className="mt-8">
        <Button label="Añadir al equipo" disabled={!ghost || !department || !name.trim()} busy={busy} onPress={() => void save()} />
      </View>
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}
