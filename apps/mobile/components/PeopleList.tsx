import type { ReactNode } from 'react';
import type { MyOrganization, OrgMember } from '@ghostaff/shared';
import { Avatar } from '@/components/chat/Avatar';
import { ListRow, ListSection } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';

/** A space's people, each opening their page. In Empresa, and before the tabs for an owner who has to name another. */
export function PeopleList({ space, members, onOpen, children }: { space: MyOrganization; members: OrgMember[]; onOpen: (userId: string) => void; children?: ReactNode }) {
  const { session } = useAuth();
  const me = session?.user.id;
  return (
    <ListSection flush footer={`Firmas como ${space.displayName}`}>
      {members.map((m) => (
        <ListRow
          key={m.userId}
          leading={<Avatar name={m.displayName} id={m.userId} size={32} />}
          title={m.userId === me ? `${m.displayName} (tú)` : m.displayName}
          value={m.role === 'owner' ? 'Propietario' : undefined}
          // An owner opens anyone; a member, only themselves, to leave. A personal space is always its person's.
          {...(space.kind === 'company' && (space.role === 'owner' || m.userId === me) ? { testID: `person-${m.userId}`, chevron: true, onPress: () => onOpen(m.userId) } : {})}
        />
      ))}
      {children}
    </ListSection>
  );
}
