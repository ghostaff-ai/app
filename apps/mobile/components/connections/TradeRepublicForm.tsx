import { connectorFor } from '@ghostaff/shared';
import { confirmLogin, connectLogin, reloginLogin } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Button, ErrorText, Field } from '@/components/ui';
import { accountErrorCode } from '@/lib/connections';
import { success } from '@/lib/haptics';
import { reloadConnections, useEngine } from '@/lib/hooks/useConnections';
import { e164Phone, isPin, loginErrorMessage } from '@/lib/investments';
import { usePalette } from '@/lib/theme';

// Connecting Trade Republic (docs/plans/ongoing/personal-finance.md): Conexiones › Trade Republic, and the card an
// agent shows in the chat when it asks for it. The form takes the phone (+34 already there) and the 4-digit PIN in a
// secure field and sends them to the engine once, which keeps them in its vault; the PIN never stays here. Trade
// Republic then asks the person to approve the access in its app, and we ask the engine every 3 s, for up to
// 2 minutes, whether they did. Signing in again (`relogin`) uses what the engine keeps: no form, only the wait.

const provider = 'traderepublic';
const name = connectorFor(provider).name;
/** How often we ask whether the person approved it, and how many times before we give up (2 minutes). */
export const POLL_MS = 3000;
const POLLS = 40;
/** A poll that didn't reach the engine: the wait goes on, the person may be approving it right now. */
const PASSING = new Set(['unreachable', 'timeout']);

const PIN_INPUT = {
  autoCapitalize: 'none',
  autoCorrect: false,
  autoComplete: 'off',
  secureTextEntry: true,
  textContentType: 'password',
  keyboardType: 'number-pad',
  maxLength: 4,
} as const;
const PHONE_INPUT = { autoComplete: 'tel', keyboardType: 'phone-pad', textContentType: 'telephoneNumber' } as const;

type Step = 'form' | 'working' | 'waiting' | 'expired' | 'done';

export function TradeRepublicForm({
  orgId,
  relogin = false,
  onConnected,
}: {
  orgId: string;
  /** Sign in again with the phone and PIN the engine keeps: it starts at once and only waits for the approval. */
  relogin?: boolean;
  onConnected: () => Promise<void> | void;
}) {
  const engine = useEngine();
  const c = usePalette();
  const [phone, setPhone] = useState('+34 ');
  const [pin, setPin] = useState('');
  const [step, setStep] = useState<Step>(relogin ? 'working' : 'form');
  const [error, setError] = useState<string | null>(null);
  // Gone from the screen: no more polls, nothing set.
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  /** Asks every few seconds whether the person approved `pendingId` in Trade Republic's app. */
  const wait = useCallback(
    (pendingId: string) => {
      if (!engine) return;
      setStep('waiting');
      let polls = 0;
      const poll = async () => {
        timer.current = null;
        if (!alive.current) return;
        polls += 1;
        let result: 'ok' | 'waiting' | 'expired';
        try {
          result = await confirmLogin(engine, { orgId, provider, pendingId });
        } catch (e) {
          if (!alive.current) return;
          if (!PASSING.has(accountErrorCode(e)) || polls >= POLLS) {
            setError(loginErrorMessage(e, name));
            setStep(relogin ? 'expired' : 'form');
            return;
          }
          result = 'waiting';
        }
        if (!alive.current) return;
        if (result === 'ok') {
          setStep('done');
          success();
          await reloadConnections();
          if (alive.current) await onConnected();
        } else if (result === 'expired' || polls >= POLLS) {
          setStep('expired');
        } else {
          timer.current = setTimeout(() => void poll(), POLL_MS);
        }
      };
      timer.current = setTimeout(() => void poll(), POLL_MS);
    },
    [engine, orgId, relogin, onConnected],
  );

  /** Starts the sign-in: with the form's phone and PIN, or again with what the engine keeps. */
  const start = useCallback(
    async (login: { phone: string; pin: string } | null) => {
      if (!engine) return;
      setStep('working');
      setError(null);
      try {
        const { pendingId } = login ? await connectLogin(engine, { orgId, provider, ...login }) : await reloginLogin(engine, { orgId, provider });
        if (alive.current) wait(pendingId);
      } catch (e) {
        if (!alive.current) return;
        setError(loginErrorMessage(e, name));
        setStep(login ? 'form' : 'expired');
      }
    },
    [engine, orgId, wait],
  );

  // Signing in again starts on its own: the person already asked for it.
  const started = useRef(false);
  useEffect(() => {
    if (!relogin || started.current || !engine) return;
    started.current = true;
    void start(null);
  }, [relogin, engine, start]);

  const e164 = e164Phone(phone);
  const submit = () => {
    if (!e164 || !isPin(pin)) return;
    const login = { phone: e164, pin };
    // The PIN goes once, to the engine: never kept here, whatever happens next.
    setPin('');
    void start(login);
  };

  // Connected: whoever showed the form says so.
  if (step === 'done') return null;

  if (step === 'waiting' || (step === 'working' && relogin)) {
    return (
      <View className="flex-row items-center rounded-2xl bg-card px-4 py-3.5">
        <ActivityIndicator size="small" color={c.muted} />
        <Text accessibilityLiveRegion="polite" className="ml-3 flex-1 text-base leading-[22px] text-ink">
          Abre la app de Trade Republic y aprueba el acceso
        </Text>
      </View>
    );
  }

  if (step === 'expired') {
    return (
      <View>
        <Text accessibilityLiveRegion="polite" className="text-base leading-[22px] text-no">
          {error ?? 'No lo aprobaste a tiempo.'}
        </Text>
        <View className="mt-3">
          <Button
            label="Volver a intentarlo"
            variant="secondary"
            onPress={() => {
              setError(null);
              if (relogin) void start(null);
              else setStep('form');
            }}
          />
        </View>
      </View>
    );
  }

  const working = step === 'working';
  return (
    <View>
      <Field label="Teléfono" value={phone} onChangeText={setPhone} editable={!working} {...PHONE_INPUT} />
      <Field
        label="PIN"
        hint="Las 4 cifras con las que entras en la app."
        value={pin}
        onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))}
        editable={!working}
        onSubmitEditing={submit}
        {...PIN_INPUT}
      />
      <ErrorText>{error}</ErrorText>
      <View className="mt-5">
        <Button testID="tr-connect" label="Conectar" busy={working} disabled={!e164 || !isPin(pin)} onPress={submit} />
      </View>
    </View>
  );
}
