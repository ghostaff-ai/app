import { connectorFor } from '@ghostaff/shared';
import { confirmLogin, connectLogin, EngineError, reloginLogin } from '@ghostaff/shared/services';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Button, ErrorText, Field } from '@/components/ui';
import { accountErrorCode } from '@/lib/connections';
import { success } from '@/lib/haptics';
import { reloadConnections, useEngine } from '@/lib/hooks/useConnections';
import { e164Phone, investmentErrorMessage, isPin } from '@/lib/investments';
import { usePalette } from '@/lib/theme';

// Connecting Trade Republic (docs/plans/ongoing/personal-finance.md): Conexiones › Trade Republic, and the card an
// agent shows in the chat when it asks for it. The form takes the phone (+34 already there) and the 4-digit PIN in a
// secure field and sends them to the engine once, which keeps them in its vault; the PIN never stays here. Trade
// Republic then asks the person to approve the access in its app, and we ask the engine every 3 s, for up to
// 2 minutes by the clock, whether they did. A poll that fails on the way (Trade Republic or the network down) doesn't
// end the wait; one the engine no longer knows (404) has expired. Signing in again (`relogin`) uses what the engine
// keeps: no form, only the wait. Once approved, the connections are read again and the caller takes it over; if
// that fails, «Volver a intentarlo» does only that again.

const provider = 'traderepublic';
const name = connectorFor(provider).name;
/** How often we ask whether the person approved it, and for how long, by the clock. */
export const POLL_MS = 3000;
export const WAIT_MS = 120_000;
/** A poll that failed on the way, at Trade Republic or on the network: the wait goes on, they may be approving it now. */
const PASSING = new Set(['provider_unavailable', 'unreachable', 'timeout']);
/** A poll for a sign-in the engine no longer knows: it expired. */
const isGone = (e: unknown) => accountErrorCode(e) === 'not_found' || (e instanceof EngineError && e.status === 404);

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

/** `finishing`: approved, reading it back and handing it over; `unfinished`: one of those failed. */
type Step = 'form' | 'working' | 'waiting' | 'expired' | 'finishing' | 'unfinished' | 'done';

export function TradeRepublicForm({
  orgId,
  relogin = false,
  onStarted,
  onConnected,
}: {
  orgId: string;
  /** Sign in again with the phone and PIN the engine keeps: it starts at once and only waits for the approval. */
  relogin?: boolean;
  /** A sign-in is under way: whoever shows the form keeps it up until it ends. */
  onStarted?: () => void;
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
  // The caller's latest: the card hands over a new one on every render, and a wait outlives several.
  const connectedRef = useRef(onConnected);
  connectedRef.current = onConnected;

  /** Approved: reads the connections again and lets the caller take it over; done only once both worked. */
  const finish = useCallback(async () => {
    setStep('finishing');
    setError(null);
    try {
      await reloadConnections();
      if (!alive.current) return;
      await connectedRef.current();
      if (!alive.current) return;
      success();
      setStep('done');
    } catch (e) {
      if (!alive.current) return;
      setError(investmentErrorMessage(e, name));
      setStep('unfinished');
    }
  }, []);

  /** Asks every few seconds whether the person approved `pendingId` in Trade Republic's app. */
  const wait = useCallback(
    (pendingId: string) => {
      if (!engine) return;
      setStep('waiting');
      const deadline = Date.now() + WAIT_MS;
      const poll = async () => {
        timer.current = null;
        if (!alive.current) return;
        let result: 'ok' | 'waiting' | 'expired';
        try {
          result = await confirmLogin(engine, { orgId, provider, pendingId });
        } catch (e) {
          if (!alive.current) return;
          if (isGone(e)) result = 'expired';
          else if (PASSING.has(accountErrorCode(e))) result = 'waiting';
          else {
            setError(investmentErrorMessage(e, name));
            setStep(relogin ? 'expired' : 'form');
            return;
          }
        }
        if (!alive.current) return;
        const left = deadline - Date.now();
        if (result === 'ok') void finish();
        else if (result === 'expired' || left <= 0) setStep('expired');
        else timer.current = setTimeout(() => void poll(), Math.min(POLL_MS, left));
      };
      timer.current = setTimeout(() => void poll(), POLL_MS);
    },
    [engine, orgId, relogin, finish],
  );

  /** Starts the sign-in: with the form's phone and PIN, or again with what the engine keeps. */
  const start = useCallback(
    async (login: { phone: string; pin: string } | null) => {
      if (!engine) return;
      setStep('working');
      setError(null);
      onStarted?.();
      try {
        const { pendingId } = login ? await connectLogin(engine, { orgId, provider, ...login }) : await reloginLogin(engine, { orgId, provider });
        if (alive.current) wait(pendingId);
      } catch (e) {
        if (!alive.current) return;
        setError(investmentErrorMessage(e, name));
        setStep(login ? 'form' : 'expired');
      }
    },
    [engine, orgId, wait, onStarted],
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

  if (step === 'unfinished') {
    return (
      <View>
        <Text accessibilityLiveRegion="polite" className="text-base leading-[22px] text-no">
          {error}
        </Text>
        <View className="mt-3">
          <Button label="Volver a intentarlo" variant="secondary" onPress={() => void finish()} />
        </View>
      </View>
    );
  }

  if (step === 'waiting' || step === 'finishing' || (step === 'working' && relogin)) {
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
