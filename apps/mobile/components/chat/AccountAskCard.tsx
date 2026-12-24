import { type AccountAskPart, type AccountProvider, type CatalogueConnector, CONNECTORS } from '@ghostaff/shared';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { BankPicker } from '@/components/connections/BankPicker';
import { ConnectorLogo } from '@/components/connections/ConnectorLogo';
import { MailboxForm } from '@/components/connections/MailboxForm';
import { MailSourceConnect } from '@/components/connections/MailSourcePage';
import { TradeRepublicForm } from '@/components/connections/TradeRepublicForm';
import { Announced } from '@/components/ui';
import { type AskControls, isBankAsk, isLoginAsk, isMailboxAsk, isMailSourceAsk } from '@/lib/hooks/useAccountAsks';

// An agent asking for an account it lacks (docs/plans/ongoing/connector-in-
// chat.md): what it needs and why, and one button for whoever can get it. An
// owner connects it (or gives it to the agent) right here; anyone else reads who
// can. An app we can't connect yet can be asked for. Once it's there, the agent
// goes on in a new message and the card says who made it possible.
// A mailbox connects in the card itself (mail-from-direccion.md): its form asks for the address, gives the
// provider's steps and takes the password in a secure field; an app password pasted in the chat lands there.
// A bank connects in the card too (personal-finance.md): its button opens the bank picker, and picking one signs in
// there; once it's connected the agent gets it and goes on, as with a mailbox.
// Trade Republic connects in the card with its login form (or, once it stopped answering, only its approval in the
// app), and MyInvestor with the «Conectar» that reads it from the mailbox's mails (or the way to Correo first).

/** The banks a card shows before a search: the usual ones and a few more, so the chat stays short. */
const CARD_BANKS = 6;

const catalogue = (id: string | undefined) => (id ? ((CONNECTORS as readonly CatalogueConnector[]).find((c) => c.id === id) ?? null) : null);

function titleOf(ask: AccountAskPart): string {
  // A bank's: another one, or one of them whose consent is over (the agent «has» banks while any one works).
  if (ask.another) return isBankAsk(ask) ? 'Conectar otro banco o renovar uno' : 'Conectar otro buzón';
  switch (ask.need) {
    case 'reconnect':
      return `${ask.name} ya no me da acceso`;
    case 'grant':
      return `${ask.name} está conectada, pero no la tengo`;
    case 'unsupported':
      return `Todavía no podemos conectar ${ask.name}`;
    default:
      return `Necesito acceso a ${ask.name}`;
  }
}

function buttonOf(ask: AccountAskPart): string {
  if (isMailboxAsk(ask)) return ask.another ? 'Conectar otro buzón' : ask.need === 'reconnect' ? 'Volver a poner la contraseña' : 'Conectar tu correo';
  if (isBankAsk(ask) && ask.need !== 'grant') return ask.another ? 'Elegir el banco' : ask.need === 'reconnect' ? 'Volver a conectar tu banco' : 'Conectar tu banco';
  switch (ask.need) {
    case 'reconnect':
      return 'Volver a conectar';
    case 'grant':
      return 'Darle acceso';
    case 'unsupported':
      return 'Pedirlo';
    default:
      return `Conectar ${ask.name}`;
  }
}

/** Who can do it, for someone who can't; null when the viewer can. */
function whoCan(ask: AccountAskPart, controls: AskControls): string | null {
  if (ask.need === 'unsupported' || controls.canConnect) return null;
  const who = controls.owners.length ? `: ${controls.owners.join(', ')}` : '';
  return ask.need === 'grant' ? `Se lo da quien es propietario${who}.` : `Lo conecta quien es propietario${who}.`;
}

export function AccountAskCard({ ask, controls, writing = false }: { ask: AccountAskPart; controls?: AskControls; writing?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connector = catalogue(ask.connector);
  const done = ask.status === 'done';
  const requested = ask.need === 'unsupported' && !!controls?.requested(ask.name);
  const resuming = !done && !!controls?.resuming(ask.askId);
  const cannot = controls ? whoCan(ask, controls) : null;
  const canPress = !!controls && !done && !writing && !requested && !resuming && cannot === null;
  // A mailbox to connect or fix: the card's own form, opened by its button or by a password pasted in the chat.
  const mailbox = isMailboxAsk(ask) && ask.need !== 'grant';
  // A bank to connect or fix: the bank picker, opened by its button.
  const bank = isBankAsk(ask) && ask.need !== 'grant';
  // Trade Republic: its login, or only the approval again once it stopped answering.
  const login = isLoginAsk(ask) && ask.need !== 'grant';
  // MyInvestor: read from a connected mailbox's mails.
  const mailSource = isMailSourceAsk(ask) && ask.need !== 'grant';
  const inCard = mailbox || bank || login || mailSource;
  const offered = controls?.offered(ask.askId);
  const [formOpen, setFormOpen] = useState(false);
  const [banking, setBanking] = useState<string | null>(null);
  // Connected here, but the agent couldn't go on yet (it was answering): the button only lets it go on.
  const [connected, setConnected] = useState(false);
  const formReady = canPress && !connected && !!controls?.orgId;
  const showForm = mailbox && formReady && (formOpen || !!offered);
  const showBanks = bank && formReady && formOpen;
  // A sign-in under way stays, whatever the card would offer now: unmounting it would abandon the wait.
  const [loginStarted, setLoginStarted] = useState(false);
  const showLogin = login && !connected && !!controls?.orgId && (loginStarted || (formReady && formOpen));
  const showMailSource = mailSource && formReady && formOpen;

  const accountIn = async () => {
    if (!controls) return;
    setConnected(true);
    setFormOpen(false);
    setError(await controls.accountIn(ask));
  };

  const pickBank = async (name: string) => {
    if (!controls) return;
    setBanking(name);
    setError(null);
    try {
      const said = await controls.connectBank(name);
      if (!said) return; // they closed the bank's page
      if (said.ok) await accountIn();
      else setError(said.text);
    } catch {
      setError('No se ha podido. Inténtalo otra vez.');
    } finally {
      setBanking(null);
    }
  };

  const press = async () => {
    if (!controls) return;
    if (inCard && connected) {
      setBusy(true);
      setError(null);
      try {
        setError(await controls.accountIn(ask));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (inCard) {
      setFormOpen(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setError(await controls.act(ask));
    } catch {
      setError('No se ha podido. Inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  };

  const status = done
    ? `${ask.need === 'grant' ? 'Acceso dado' : 'Conectada'}${ask.doneBy ? ` por ${ask.doneBy}` : ''}`
    : requested
      ? 'Pedido. Contamos cada petición para decidir qué conectar después.'
      : resuming
        ? 'Ya está. Sigo con ello…'
        : null;

  return (
    <View className="mt-2 rounded-xl border border-line bg-card p-3" accessibilityLabel={`${titleOf(ask)}. ${ask.why}`}>
      <View className="flex-row items-center">
        <ConnectorLogo id={ask.connector ?? ''} name={ask.name} size={28} />
        <Text className="ml-2.5 shrink text-footnote font-semibold text-ink">{titleOf(ask)}</Text>
      </View>
      {ask.why ? <Text className="mt-1.5 text-caption text-muted">{ask.why}</Text> : null}
      {connector?.before && ask.need === 'connect' && !done && cannot === null && !showForm && !showBanks && !showLogin && !showMailSource ? <Text className="mt-1 text-caption text-muted">{connector.before}</Text> : null}
      {status ? (
        <Text accessibilityLiveRegion="polite" className={`mt-2 text-caption ${done ? 'text-ok' : 'text-muted'}`}>
          {status}
        </Text>
      ) : null}
      {showForm ? (
        <View className="mt-3">
          <MailboxForm orgId={controls!.orgId!} initialAddress="" initialPassword={offered} onConnected={accountIn} />
        </View>
      ) : showBanks ? (
        <View className="mt-3">
          <BankPicker orgId={controls!.orgId!} busy={banking} limit={CARD_BANKS} onPick={(name) => void pickBank(name)} />
        </View>
      ) : showLogin ? (
        <View className="mt-3">
          <TradeRepublicForm orgId={controls!.orgId!} relogin={ask.need === 'reconnect'} onStarted={() => setLoginStarted(true)} onConnected={accountIn} />
        </View>
      ) : showMailSource ? (
        <View className="mt-3">
          <MailSourceConnect orgId={controls!.orgId!} provider={ask.connector as AccountProvider} onConnected={accountIn} />
        </View>
      ) : canPress ? (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void press()}
          className="mt-3 min-h-[44px] items-center justify-center rounded-full bg-accent px-3 py-2"
        >
          {busy ? <ActivityIndicator size="small" /> : <Text className="text-footnote font-semibold text-on-accent">{inCard && connected ? 'Seguir' : buttonOf(ask)}</Text>}
        </Pressable>
      ) : null}
      {cannot && !done ? <Text className="mt-2 text-caption text-muted">{cannot}</Text> : null}
      {error ? (
        <Announced className="mt-2 text-caption text-no">
          {error}
        </Announced>
      ) : null}
    </View>
  );
}
