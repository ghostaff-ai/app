import { describeError } from '@ghostaff/shared';
import { type AccountSpaces, accountSpaces, listMyOrganizations, needsFreshSignIn } from '@ghostaff/shared/services';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { AppleButton } from '@/components/auth/AppleButton';
import { CodeStep } from '@/components/auth/CodeStep';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { close } from '@/components/CloseButton';
import { ChatCircleDots, SealCheck, User } from '@/components/icons';
import { KeyboardScroll } from '@/components/KeyboardScroll';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, RowIcon, ScreenTitle } from '@/components/ui';
import { closeAccount, dayIfClosedNow, longDay } from '@/lib/accountClosing';
import { useAuth } from '@/lib/auth/AuthContext';
import { friendlyAuthError } from '@/lib/auth/errors';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { listText } from '@/lib/listText';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';

// «Borrar mi cuenta», last in «Tu cuenta», and on each step before the tabs (leave-and-export.md):
// what goes, what stays and the day; the person proves it is them, since a phone left open is not enough; then
// one red button. The only owner of a space with others in it sees those spaces instead: each needs another
// owner first.

/**
 * `top`: the room above its title, where the header leaves it to the screen (lib/tabs.ts). `people`: where a space's
 * people are, which someone held before the tabs can't open in Empresa.
 */
export function DeleteAccount({ top = 0, people = '/empresa?seccion=personas' }: { top?: number; people?: '/empresa?seccion=personas' | '/personas' }) {
  const { organizations, choose, enter } = useActiveOrg();
  const { session, sendCode, verifyCode, signOutElsewhere } = useAuth();
  const desktop = useIsDesktop();
  const [spaces, setSpaces] = useState<AccountSpaces | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<'who' | 'code' | 'sure'>('who');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const me = session?.user;
  const userId = me?.id;
  const email = me?.email ?? '';
  const load = useCallback(async () => {
    if (!userId) return;
    try {
      // Read now, not the list the app opened with: a space made or joined elsewhere since goes too, or stops it.
      setSpaces(await accountSpaces(supabase, userId, await listMyOrganizations(supabase, userId)));
      setLoadError(null);
    } catch (e) {
      setLoadError(describeError(e).text);
    }
  }, [userId]);
  // Again on the way back from a space's people, where another may have been made an owner.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const run = async (work: () => Promise<void>, say = friendlyAuthError) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(say(e));
    } finally {
      setBusy(false);
    }
  };
  const again = (work: () => Promise<void>) =>
    void run(async () => {
      await work();
      setStep('sure');
    });
  const remove = () =>
    void run(
      async () => {
        try {
          await closeAccount(userId!);
        } catch (e) {
          if (needsFreshSignIn(e)) {
            setStep('who');
            throw new Error('Ha pasado un rato. Confirma otra vez que eres tú.');
          }
          await load();
          throw e;
        }
        // The other devices lose their session; this one goes on to the day and the way back (cuenta-cerrada).
        await signOutElsewhere().catch(() => undefined);
        await enter();
      },
      (e) => describeError(e).text,
    );

  if (!me) return null;
  if (!spaces)
    return loadError ? <Notice title="No hemos podido cargarlo" body={loadError} action={<Button label="Reintentar" onPress={() => void load()} />} /> : <Loading />;

  const ways = (me.app_metadata.providers as string[] | undefined) ?? [];
  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 64,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      {spaces.onlyOwner.length ? (
        <>
          <ScreenTitle subtitle="Antes, haz propietario a otra persona: ahora solo lo eres tú.">Borrar mi cuenta</ScreenTitle>
          <ListSection header="Se quedarían sin propietario">
            {spaces.onlyOwner.map((s) => (
              <ListRow
                key={s.id}
                testID={`only-owner-${s.id}`}
                leading={<SpaceAvatar space={s} size={32} />}
                title={s.name}
                subtitle="Ver sus personas"
                chevron
                onPress={() =>
                  void run(
                    async () => {
                      if (organizations.some((o) => o.id === s.id)) choose(s.id);
                      else await enter(s.id);
                      router.navigate(people);
                    },
                    (e) => describeError(e).text,
                  )
                }
              />
            ))}
          </ListSection>
        </>
      ) : (
        <>
          <ScreenTitle subtitle={`Se borra del todo el ${longDay(dayIfClosedNow())}. Hasta ese día puedes entrar y recuperarla.`}>Borrar mi cuenta</ScreenTitle>
          {/* Out of the way of the code's box, which would fall below the phone's screen with its error. */}
          {step === 'code' ? null : <Goes spaces={spaces} />}

          {step === 'sure' ? (
            <View className="mt-8 gap-3">
              <Button testID="account-delete-confirm" label="Borrar mi cuenta" variant="danger" busy={busy} onPress={remove} />
              <Button label="Cancelar" variant="plain" disabled={busy} onPress={close} />
            </View>
          ) : (
            <>
              <Text className="mt-8 text-base text-muted">{step === 'code' ? `Te hemos mandado un código a ${email}.` : 'Antes, confirma que eres tú.'}</Text>
              {step === 'code' ? (
                <CodeStep
                  email={email}
                  label="Seguir"
                  busy={busy}
                  onVerify={(code) => again(() => verifyCode(email, code))}
                  onResend={async () => {
                    setError(null);
                    try {
                      await sendCode(email);
                    } catch (e) {
                      setError(friendlyAuthError(e));
                      throw e;
                    }
                  }}
                />
              ) : (
                <View className="mt-4 gap-3">
                  {ways.includes('apple') ? <AppleButton again onSignIn={again} /> : null}
                  {ways.includes('google') ? <GoogleButton again onSignIn={again} disabled={busy} /> : null}
                  <Button
                    testID="account-send-code"
                    label="Mandarme un código"
                    busy={busy}
                    onPress={() =>
                      void run(async () => {
                        await sendCode(email);
                        setStep('code');
                      })
                    }
                  />
                </View>
              )}
            </>
          )}
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </KeyboardScroll>
  );
}

/** What goes and what stays. */
function Goes({ spaces }: { spaces: AccountSpaces }) {
  return (
    <>
      <ListSection header="Qué se borra">
        <ListRow leading={<RowIcon icon={User} />} title="Tu cuenta" subtitle="Tu nombre, tu correo, tu foto y las cuentas que conectaste" />
        {spaces.alone.map((s) => (
          <ListRow key={s.id} testID={`goes-${s.id}`} leading={<SpaceAvatar space={s} size={32} />} title={s.name} subtitle="Solo estás tú: se cierra y se borra entero" />
        ))}
      </ListSection>
      {spaces.shared.length ? (
        <ListSection header={`Qué se queda en ${listText(spaces.shared.map((s) => s.name))}`}>
          <ListRow leading={<RowIcon icon={ChatCircleDots} />} title="Lo que escribiste" subtitle="Sin tu nombre: pondrá «Antiguo miembro»" />
          <ListRow leading={<RowIcon icon={SealCheck} />} title="Lo que decidiste" subtitle="Con tu nombre" />
        </ListSection>
      ) : null}
    </>
  );
}
