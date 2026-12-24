import { type Connection, describeError, type MembershipRole, type MyOrganization } from '@ghostaff/shared';
import { connectionsOfMember, isOutAlready, leaveOrganization, removeMember, setMemberRole } from '@ghostaff/shared/services';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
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

// Someone in the company, from Empresa › Personas (leave-and-export.md): an owner changes what they are and,
// last, takes them out; on your own page, you leave. Both are confirmed in place, naming what stops.

const ROLES: { role: MembershipRole; title: string; subtitle: string }[] = [
  { role: 'owner', title: 'Propietario', subtitle: 'Ve y cambia todo, y puede cerrar la empresa' },
  { role: 'member', title: 'Miembro', subtitle: 'Habla con los agentes a los que tiene acceso' },
];

/** `top`: the room above its title, where the header leaves it to the screen (lib/tabs.ts). `held`: before the tabs, where «Nombre y logo» can't be opened. */
export function PersonPage({ top = 0, held = false }: { top?: number; held?: boolean }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { active } = useActiveOrg();
  // Another company under the page (a push tapped, «Tus espacios») is another page: a confirmation
  // opened for one must never act on the other.
  return active && id ? <PersonIn key={`${active.id}:${id}`} active={active} id={id} top={top} held={held} /> : null;
}

function PersonIn({ active, id, top, held }: { active: MyOrganization; id: string; top: number; held: boolean }) {
  const { enter, reload: reloadSpaces } = useActiveOrg();
  const { session } = useAuth();
  const { members, loading, error: unread, reload } = useMembers(active.id);
  const desktop = useIsDesktop();
  // What was just chosen, shown before the database has answered.
  const [chosen, setChosen] = useState<MembershipRole | null>(null);
  const [connected, setConnected] = useState<Connection[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const orgId = active.id;
  useEffect(() => {
    let alive = true;
    // Unread, the confirmation still says that what they connected stops, without naming it.
    connectionsOfMember(supabase, orgId, id).then((c) => alive && setConnected(c), () => undefined);
    return () => {
      alive = false;
    };
  }, [orgId, id]);

  const person = members.find((m) => m.userId === id);
  if (!person && unread && !busy) return <Notice title="No hemos podido cargarlo" body={unread} action={<Button label="Reintentar" onPress={() => void reload()} />} />;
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
      // It stays chosen: reading the people again may fail, and it is done all the same.
      await reload();
    } catch (e) {
      setChosen(null);
      setError(describeError(e).text);
    } finally {
      setBusy(false);
    }
  };
  const goAway = async () => {
    setBusy(true);
    setError(null);
    try {
      await (me ? leaveOrganization(supabase, active.id) : removeMember(supabase, active.id, person.userId)).catch((e: unknown) => {
        if (!isOutAlready(e)) throw e;
      });
      // Gone from this page meanwhile: what they are looking at now stays where it is.
      if (me) {
        if (!here.current) return reloadSpaces();
        await enter();
        router.replace('/');
      } else {
        await reload();
        if (here.current) router.back();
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
        <ListSection header="Qué es en la empresa" choice="Qué es en la empresa">
          {ROLES.map((r) => (
            <ListRow key={r.role} testID={`role-${r.role}`} title={r.title} subtitle={r.subtitle} checked={role === r.role} onPress={() => void change(r.role)} />
          ))}
        </ListSection>
      ) : null}

      {me && onlyOwner ? (
        <ListSection footer={
            members.length > 1 ? 'Para salir, haz propietario a otra persona antes.' : held ? 'Solo estás tú: se cierra al borrar tu cuenta.' : 'Solo estás tú: para dejarla, ciérrala en «Nombre y logo».'
          }>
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
    : `Deja de entrar en ${company} ahora mismo. Lo que escribió y decidió se queda, con su nombre, y los agentes que llevaba pasan a ti.${stop}`;
}
