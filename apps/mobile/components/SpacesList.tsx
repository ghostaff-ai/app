import { describeError } from '@ghostaff/shared';
import { createPersonalSpace } from '@ghostaff/shared/services';
import { useState } from 'react';
import { View } from 'react-native';
import { Check, Icon, Plus, User, UsersThree } from '@/components/icons';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { Badge, ErrorText, ListRow, ListSection, RowIcon } from '@/components/ui';
import { useWaitingCounts } from '@/lib/hooks/useDecisions';
import { longDay } from '@/lib/accountClosing';
import { useClosingSpaces } from '@/lib/closingSpaces';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// «Tus espacios» (three-tabs.md, decision 11; welcome-and-spaces.md): your spaces, personal first,
// each with how many decisions wait in it, one tap to switch; then your personal space if you have
// none, and creating or joining a company. One an owner closed stays listed until it is deleted. On its own screen (app/(app)/organizaciones.tsx) and,
// `flat`, in the menu under the space's logo (SpacesMenu). `onDone` closes whichever it is in;
// `onLeave` closes it and opens another screen.

export function SpacesList({ flat, onDone, onLeave }: { flat?: boolean; onDone: () => void; onLeave: (path: '/crear-empresa' | '/unirme' | `/espacio-cerrado?id=${string}`) => void }) {
  const { organizations, active, choose, enter } = useActiveOrg();
  const { mine: closing } = useClosingSpaces();
  const waiting = useWaitingCounts(organizations.map((o) => o.id));
  const hasPersonal = organizations.some((o) => o.kind === 'personal');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const makePersonal = async () => {
    setBusy(true);
    setError(null);
    try {
      const space = await createPersonalSpace(supabase);
      await enter(space.id);
      onDone();
    } catch (e) {
      const d = describeError(e);
      setError(d.kind === 'unknown' ? 'No hemos podido crear tu espacio. Prueba otra vez.' : d.text);
      setBusy(false);
    }
  };

  return (
    <>
      <ListSection flat={flat}>
        {organizations.map((o) => {
          const here = o.id === active?.id;
          const count = waiting[o.id] ?? 0;
          return (
            <ListRow
              key={o.id}
              testID={`space-${o.id}`}
              leading={<SpaceAvatar space={o} size={32} />}
              title={o.name}
              subtitle={o.kind === 'personal' ? 'Solo tú' : `Firmas como ${o.displayName}`}
              accessibilityLabel={`${o.name}${count ? `, ${count === 1 ? '1 te espera' : `${count} te esperan`}` : ''}${here ? ', el que tienes abierto' : ''}`}
              trailing={
                <View className="flex-row items-center gap-2">
                  <Badge count={count} />
                  {here ? <Icon icon={Check} size={18} weight="bold" /> : null}
                </View>
              }
              onPress={() => {
                choose(o.id);
                onDone();
              }}
            />
          );
        })}
        {closing.map((o) => (
          <ListRow
            key={o.id}
            testID={`closing-${o.id}`}
            leading={<SpaceAvatar space={o} size={32} />}
            title={o.name}
            subtitle={`Se borra el ${longDay(o.closesOn)}`}
            chevron
            onPress={() => onLeave(`/espacio-cerrado?id=${o.id}`)}
          />
        ))}
      </ListSection>

      <ListSection flat={flat}>
        {hasPersonal ? null : (
          <ListRow
            leading={<RowIcon icon={User} />}
            title="Crear tu espacio personal"
            subtitle={busy ? 'Creándolo…' : undefined}
            chevron
            onPress={busy ? undefined : () => void makePersonal()}
          />
        )}
        <ListRow leading={<RowIcon icon={Plus} />} title="Crear una empresa" chevron onPress={() => onLeave('/crear-empresa')} />
        <ListRow leading={<RowIcon icon={UsersThree} />} title="Unirme a una empresa" chevron onPress={() => onLeave('/unirme')} />
      </ListSection>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
