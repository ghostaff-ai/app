import { describeError } from '@ghostaff/shared';
import { useState } from 'react';
import { OnboardingStep } from '@/components/onboarding/OnboardingStep';
import { Button, ErrorText } from '@/components/ui';
import { accountIsBack, longDay, reopenAccount, useAccountClosing } from '@/lib/accountClosing';
import { useAuth } from '@/lib/auth/AuthContext';
import { listText } from '@/lib/listText';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// All an account being deleted shows (leave-and-export.md): the day, and a way to bring it back. A space
// that had already begun to be deleted doesn't come back with it, and is told before going on.

export default function CuentaCerrada() {
  const { day } = useAccountClosing();
  const { enter } = useActiveOrg();
  const { signOut } = useAuth();
  const [lost, setLost] = useState<(string | null)[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(describeError(e).text);
    } finally {
      setBusy(false);
    }
  };
  // Their spaces first: without one, the way in would pass by «¿Para qué vas a usar Ghostaff?» on its way.
  const goOn = async () => {
    await enter();
    accountIsBack();
  };
  const keep = () =>
    run(async () => {
      const gone = await reopenAccount();
      if (gone.length) setLost(gone);
      else await goOn();
    });

  if (lost.length)
    return (
      <OnboardingStep
        ghost="base"
        title="Tu cuenta está de vuelta"
        line={lostText(lost)}
        action={
          <>
            <Button testID="account-go-on" label="Seguir" busy={busy} onPress={() => void run(goOn)} />
            <ErrorText>{error}</ErrorText>
          </>
        }
      />
    );
  return (
    <OnboardingStep
      ghost="base"
      title={day && new Date(day) > new Date() ? `Tu cuenta se borra el ${longDay(day)}` : 'Tu cuenta se está borrando'}
      line="Si la recuperas, vuelven también los espacios donde solo estabas tú. A los demás te tienen que invitar otra vez."
      topRight={<Button label="Salir" variant="plain" size="small" onPress={() => void signOut()} />}
      action={
        <>
          <Button testID="account-keep" label="Recuperar mi cuenta" busy={busy} onPress={() => void keep()} />
          <ErrorText>{error}</ErrorText>
        </>
      }
    />
  );
}

/** «Taller» ya se estaba borrando y no vuelve. */
function lostText(lost: (string | null)[]): string {
  const names = lost.filter((n) => n !== null).map((n) => `«${n}»`);
  if (!names.length) return lost.length === 1 ? 'Uno de tus espacios ya se había borrado y no vuelve.' : 'Algunos de tus espacios ya se habían borrado y no vuelven.';
  const list = listText(names.length < lost.length ? [...names, 'algún otro espacio'] : names);
  return lost.length === 1 ? `${list} ya se estaba borrando y no vuelve.` : `${list} ya se estaban borrando y no vuelven.`;
}
