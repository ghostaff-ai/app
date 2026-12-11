import { type Connection, isLoginPhone } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';
import { accountErrorCode, accountErrorMessage } from './connections';

// What Conexiones says for the investments (docs/plans/ongoing/personal-finance.md): Trade Republic, signed in with
// the person's phone and PIN, and MyInvestor, read from its mails. One place for their pages and an agent's card
// in the chat, which connect them with the same components (TradeRepublicForm, MailSourceConnect).

/** What a connect that worked says: no agent sees these until an owner gives it (its Ajustes, or its card in a chat). */
export const CONNECTED_NOTE = 'Conectado. Para que un agente lo vea, dáselo en sus ajustes.';

const FAILED = 'No se ha podido. Inténtalo otra vez.';

/**
 * A phone as the broker takes it, E.164: «+34 600 11 22 33» → «+34600112233». A Spanish number typed without its
 * prefix gets +34, and «00» stands for «+». Null when what is left is not a phone.
 */
export function e164Phone(typed: string): string | null {
  let phone = typed.replace(/[\s().-]/g, '');
  if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
  if (/^[6789]\d{8}$/.test(phone)) phone = `+34${phone}`;
  return isLoginPhone(phone) ? phone : null;
}

/** A broker's PIN: exactly four digits. */
export const isPin = (pin: string) => /^\d{4}$/.test(pin);

/** The refusals the engine words in Spanish for the person (brokers.ts, myInvestorTools.ts): shown as they come. */
const SAID_BY_THE_ENGINE = new Set(['login_failed', 'bad_phone', 'bad_pin', 'no_mail', 'mail_unavailable']);

/**
 * What the person reads when the engine refuses Trade Republic (its sign-in, its approval, its removal) or MyInvestor
 * (read from its mails): the engine's own words where it has them, the codes every connection shares as banks say them.
 */
export function investmentErrorMessage(e: unknown, name: string): string {
  const code = accountErrorCode(e);
  if (code === 'not_in_preview') return `${name} aún no está disponible en este espacio.`;
  if (SAID_BY_THE_ENGINE.has(code) && e instanceof EngineError && e.message) return e.message;
  switch (code) {
    case 'provider_unavailable':
    case 'not_owner':
    case 'unauthorized':
    case 'not_configured':
    case 'unreachable':
    case 'not_yours':
    case 'not_found':
      return accountErrorMessage(e);
    default:
      return FAILED;
  }
}

/** The organisation's mailboxes (Conexiones › Correo). */
export const mailboxesOf = (items: readonly Connection[]) => items.filter((i) => i.kind === 'account' && i.provider === 'correo');

/** The mailbox a provider read from its mails uses; null once it is gone. */
export function sourceMailbox(items: readonly Connection[], source: Pick<Connection, 'settings'>): Connection | null {
  return mailboxesOf(items).find((m) => m.id === source.settings.mailboxId) ?? null;
}
