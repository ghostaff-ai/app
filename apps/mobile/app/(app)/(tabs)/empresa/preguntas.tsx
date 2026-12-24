import { MAIN_AGENT_NAME } from '@ghostaff/shared';
import { createCheckIn, isMainAgent, setRoutinePaused } from '@ghostaff/shared/services';
import { useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { type CheckInRow, checkInRows } from '@/lib/checkIns';
import { stillUnknown } from '@/lib/cache';
import { selection } from '@/lib/haptics';
import { useAgents } from '@/lib/hooks/useAgents';
import { useRoutines } from '@/lib/hooks/useRoutines';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { routineRefusal } from '@/lib/routines';
import { supabase } from '@/lib/supabase';
import { useTabStackScreenTop } from '@/lib/tabs';

// «Preguntas de Dirección», in a personal space's Perfil tab (direccion-goes-after-you.md,
// «Check-ins»): the catalogue, each off until the person turns it on. On, it is a routine of
// Dirección's (checkIns.ts): at its hour Dirección asks in its chat, with a push, and the person
// answers with a tap or a voice note. A tap on one that is on opens it to change its days or hour.
// Off pauses it, so its hour is kept for the next time.

export default function Preguntas() {
  const { session } = useAuth();
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  const { items: agents, loading: agentsLoading } = useAgents(orgId);
  const main = agents.find(isMainAgent) ?? null;
  const { items, reload, changed, ...read } = useRoutines(orgId, main?.id ?? null);
  /** Switches turned and not yet stored: shown as turned at once (AGENTS.md, «It feels instant»), until read again. */
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  if (active?.kind !== 'personal') return <Notice title="Solo en tu espacio personal" body={`En una empresa, el chat de ${MAIN_AGENT_NAME} es de todo el equipo.`} />;
  if (agentsLoading && !main) return <Loading />;
  if (!main) return <Notice title={`No encontramos a ${MAIN_AGENT_NAME}`} />;
  // Never the switches before the routines are known, read now or kept from before: a question already on would show off,
  // and turning it on again fail. Once shown they stay: reading them again changes only what differs.
  if (stillUnknown(read)) return <Loading />;
  if (read.error) return <Notice title="No hemos podido leer tus preguntas" body={read.error} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;

  const rows = checkInRows(items, session?.user.id);

  const toggle = async (row: CheckInRow, on: boolean) => {
    selection();
    const key = row.check.key;
    setTurned((t) => ({ ...t, [key]: on }));
    setError(null);
    try {
      if (row.routine) await setRoutinePaused(supabase, row.routine.id, !on);
      else if (on) await createCheckIn(supabase, main.id, key);
      await changed();
    } catch (e) {
      // Refused, the switch goes back as it was, with why below.
      setError(routineRefusal(e));
    } finally {
      setTurned(({ [key]: _, ...rest }) => rest);
    }
  };
  const shown = (row: CheckInRow) => turned[row.check.key] ?? row.on;

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 40,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <ScreenTitle subtitle={`A su hora, ${MAIN_AGENT_NAME} te lo pregunta en su chat y te llega un aviso. Contestas con un toque o una nota de voz, y lo guarda.`}>
        Preguntas de {MAIN_AGENT_NAME}
      </ScreenTitle>
      <ListSection footer="Todas empiezan apagadas. Toca una encendida para cambiar los días o la hora.">
        {rows.map((row) => (
          <ListRow
            key={row.check.key}
            testID={`check-in-${row.check.key}`}
            title={row.check.question}
            subtitle={shown(row) ? row.when : `Apagada · ${row.when}`}
            chevron={row.on}
            href={row.on && row.routine ? { pathname: '/tarea-programada', params: { agent: main.id, id: row.routine!.id } } : undefined}
            controls={
              <Switch
                testID={`check-in-${row.check.key}-switch`}
                accessibilityLabel={`${MAIN_AGENT_NAME} te pregunta «${row.check.question}»`}
                value={shown(row)}
                disabled={row.check.key in turned}
                onValueChange={(on) => void toggle(row, on)}
              />
            }
          />
        ))}
      </ListSection>
      <View className="px-1">
        <ErrorText>{error}</ErrorText>
        <Text className="mt-2 text-footnote text-muted">También se las puedes pedir a {MAIN_AGENT_NAME} en el chat: «pregúntame cada noche qué he hecho».</Text>
      </View>
    </ScrollView>
  );
}
