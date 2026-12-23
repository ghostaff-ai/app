import { type Connection, describeError, type MembershipRole } from '@ghostaff/shared';
import { connectionsOfMember, leaveOrganization, removeMember, setMemberRole } from '@ghostaff/shared/services';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Avatar } from '@/components/chat/Avatar';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { aiAccountName, toolRows } from '@/lib/connections';
import { useMembers } from '@/lib/hooks/useChat';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { listText } from '@/lib/listText';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { useTabStackScreenTop } from '@/lib/tabs';

// Someone in the company, from Empresa › Personas (leave-and-export.md): an owner changes what they are and,
// last, takes them out; on your own page, you leave. Both are confirmed in place, naming what stops.

const ROLES: { role: MembershipRole; title: string; subtitle: string }[] = [
  { role: 'owner', title: 'Propietario', subtitle: 'Ve y cambia todo, y puede cerrar la empresa' },
  { role: 'member', title: 'Miembro', subtitle: 'Habla con los agentes a los que tiene acceso' },
];

export default function Persona() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active, enter } = useActiveOrg();
  const { session } = useAuth();
  const { members, loading, reload } = useMembers(active?.id ?? null);
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  // What was just chosen, shown before the database has answered.
  const [chosen, setChosen] = useState<MembershipRole | null>(null);
  const [connected, setConnected] = useState<Connection[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const orgId = active?.id;
  useEffect(() => {
    if (!orgId || !id) return;
    let alive = true;
    // Unread, the confirmation still says that what they connected stops, without naming it.
    connectionsOfMember(supabase, orgId, id).then((c) => alive && setConnected(c), () => undefined);
    return () => {
      alive = false;
    };
  }, [orgId, id]);

  if (!active) return null;
  const person = members.find((m) => m.userId === id);
  if (!person) return loading || busy ? <Loading /> : <Notice title="No está en la empresa" body="Puede que haya salido, o que alguien la haya quitado." />;
  const me = person.userId === session?.user.id;
  const owner = active.role === 'owner';
  const role = chosen ?? person.role;
  const onlyOwner = person.role === 'owner' && !members.some((m) => m.role === 'owner' && m.userId !== person.userId);

  const change = async (to: MembershipRole) => {
    if (busy || to === role) return;
    setChosen(to);
    setBusy(true);
    setError(null);
    try {
      await setMemberRole(supabase, active.id, person.userId, to);
      await reload();
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setChosen(null);
      setBusy(false);
    }
  };
  const goAway = async () => {
    setBusy(true);
    setError(null);
    try {
      if (me) {
        await leaveOrganization(supabase, active.id);
        await enter();
        router.replace('/');
      } else {
        await removeMember(supabase, active.id, person.userId);
        await reload();
        router.back();
      }
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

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
      <ScreenTitle subtitle={me && !owner ? 'Miembro' : undefined} right={<Avatar name={person.displayName} id={person.userId} size={40} />}>
        {me ? `${person.displayName} (tú)` : person.displayName}
      </ScreenTitle>

      {owner && !me ? (
        <ListSection header="Qué es en la empresa">
          {ROLES.map((r) => (
            <ListRow key={r.role} testID={`role-${r.role}`} title={r.title} subtitle={r.subtitle} checked={role === r.role} onPress={() => void change(r.role)} />
          ))}
        </ListSection>
      ) : null}

      {me && onlyOwner ? (
        <ListSection footer={members.length > 1 ? 'Para salir, haz propietario a otra persona antes.' : 'Solo estás tú: para dejarla, ciérrala en «Nombre y logo».'}>
          <ListRow title="Propietario" subtitle="Solo lo eres tú" />
        </ListSection>
      ) : confirming ? (
        <View className="mt-8 gap-3">
          <Text className="text-base text-ink">{consequences({ me, company: active.name, connected })}</Text>
          <Button testID="person-out-confirm" label={me ? `Sí, salir de ${active.name}` : `Sí, quitar a ${person.displayName}`} variant="danger" busy={busy} onPress={() => void goAway()} />
          <Button label="Cancelar" variant="plain" disabled={busy} onPress={() => setConfirming(false)} />
        </View>
      ) : owner || me ? (
        <ListSection>
          <ListRow testID="person-out" title={me ? `Salir de ${active.name}` : `Quitar de ${active.name}`} tone="danger" onPress={busy ? undefined : () => setConfirming(true)} />
        </ListSection>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

/** What stops and what stays, in the person's or the owner's words. */
function consequences({ me, company, connected }: { me: boolean; company: string; connected: Connection[] | null }): string {
  const names = connected ? [...connected.filter((c) => c.kind === 'ai').map(aiAccountName), ...toolRows(connected).map((t) => (t.subtitle ? `${t.subtitle} (${t.title})` : t.title))] : null;
  const stop = names === null ? ` Lo que ${me ? 'conectaste' : 'conectó'} se desconecta.` : names.length ? ` Se desconecta lo que ${me ? 'conectaste' : 'conectó'}: ${listText(names)}.` : '';
  return me
    ? `Dejas de entrar en ${company} ahora mismo. Lo que escribiste y decidiste se queda, con tu nombre.${stop}`
    : `Deja de entrar ahora mismo. Lo que escribió y decidió se queda, con su nombre, y los agentes que llevaba pasan a ti.${stop}`;
}
