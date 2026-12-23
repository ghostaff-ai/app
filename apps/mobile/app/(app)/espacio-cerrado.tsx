import { describeError } from '@ghostaff/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ExportButton } from '@/components/ExportRow';
import { DeleteAccountLink } from '@/components/onboarding/DeleteAccountLink';
import { OnboardingStep } from '@/components/onboarding/OnboardingStep';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { longDay } from '@/lib/accountClosing';
import { useAuth } from '@/lib/auth/AuthContext';
import { refreshClosingSpaces, reopenSpace, useClosingSpaces } from '@/lib/closingSpaces';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// A space an owner closed, instead of its tabs (leave-and-export.md): the day it is deleted, a way to
// bring it back and one to take everything away. With no other space, it is what they
// see on coming in, with the others they closed.

export default function EspacioCerrado() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { mine, known, error: unread, reload } = useClosingSpaces();
  const { organizations, active, enter } = useActiveOrg();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const space = id ? mine.find((o) => o.id === id) : mine[0];
  const others = organizations.some((o) => o.id !== space?.id);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      router.replace('/');
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };
  // The list of spaces may be from before this one closed or came back: read again before going to one of them.
  const leave = () => void run(async () => (active && active.id !== id ? undefined : enter(id)));
  const reopen = (closed: string) =>
    void run(async () => {
      await reopenSpace(closed);
      await enter(closed);
      await refreshClosingSpaces().catch(() => undefined);
    });

  if (!space) {
    if (busy || (!known && !unread)) return <Loading />;
    if (unread) return <Notice title="No hemos podido cargarlo" body={unread} action={<Button label="Reintentar" onPress={() => void reload()} />} />;
    return <Notice title="Ya no se está cerrando" body={error ?? 'Alguien lo ha recuperado, o ya se ha borrado.'} action={<Button label="Volver" onPress={leave} />} />;
  }

  const gone = new Date(space.closesOn) <= new Date();
  return (
    <OnboardingStep
      ghost="base"
      title={gone ? `${space.name} se está borrando` : `${space.name} se borra el ${longDay(space.closesOn)}`}
      line="Hasta entonces no entra nadie y sus agentes no trabajan. Al recuperarla vuelve como estaba, con su gente."
      topRight={
        others ? (
          <Button label="Volver" variant="plain" size="small" onPress={leave} />
        ) : (
          <Button label="Salir" variant="plain" size="small" onPress={() => void signOut()} />
        )
      }
      action={
        <>
          <Button testID="space-reopen" label="Recuperar" busy={busy} onPress={() => reopen(space.id)} />
          <ErrorText>{error}</ErrorText>
        </>
      }
      link={
        <>
          <ExportButton orgId={space.id} />
          {others ? null : (
            <>
              <Button testID="space-start-other" label="Empezar otro espacio" variant="plain" onPress={() => router.push('/empezar')} />
              <DeleteAccountLink />
            </>
          )}
        </>
      }
    >
      {others || mine.length < 2 ? null : (
        <ListSection header="También has cerrado" flush>
          {mine
            .filter((o) => o.id !== space.id)
            .map((o) => (
              <ListRow
                key={o.id}
                testID={`closing-${o.id}`}
                leading={<SpaceAvatar space={o} size={32} />}
                title={o.name}
                subtitle={`Se borra el ${longDay(o.closesOn)}`}
                chevron
                onPress={() => router.setParams({ id: o.id })}
              />
            ))}
        </ListSection>
      )}
    </OnboardingStep>
  );
}
