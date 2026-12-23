import { describeError } from '@ghostaff/shared';
import { reopenOrganization } from '@ghostaff/shared/services';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ExportButton } from '@/components/ExportRow';
import { OnboardingStep } from '@/components/onboarding/OnboardingStep';
import { Button, ErrorText, Loading, Notice } from '@/components/ui';
import { longDay } from '@/lib/accountClosing';
import { useAuth } from '@/lib/auth/AuthContext';
import { refreshClosingSpaces, useClosingSpaces } from '@/lib/closingSpaces';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// A space an owner closed, instead of its tabs (leave-and-export.md): the day it is deleted, a way to
// bring it back and one to take everything away. With no other space, it is what they see on coming in.

export default function EspacioCerrado() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { mine, known } = useClosingSpaces();
  const { organizations, enter } = useActiveOrg();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const space = id ? mine.find((o) => o.id === id) : mine[0];
  const others = organizations.length > 0;
  const leave = () => router.replace('/');

  if (!space) {
    if (!known || busy) return <Loading />;
    return <Notice title="Ya no se está cerrando" body="Alguien lo ha recuperado, o ya se ha borrado." action={<Button label="Volver" onPress={leave} />} />;
  }

  const reopen = async () => {
    setBusy(true);
    setError(null);
    try {
      await reopenOrganization(supabase, space.id);
      await enter(space.id);
      await refreshClosingSpaces().catch(() => undefined);
      leave();
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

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
          <Button testID="space-reopen" label="Recuperar" busy={busy} onPress={() => void reopen()} />
          <ErrorText>{error}</ErrorText>
        </>
      }
      link={
        <>
          <ExportButton orgId={space.id} />
          {others ? null : <Button testID="space-start-other" label="Empezar otro espacio" variant="plain" onPress={() => router.push('/empezar')} />}
        </>
      }
    />
  );
}
