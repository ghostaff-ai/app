import type { Connection } from '@ghostaff/shared';
import { accountErrorCode } from './connections';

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
  return /^\+[1-9]\d{6,14}$/.test(phone) ? phone : null;
}

/** A broker's PIN: exactly four digits. */
export const isPin = (pin: string) => /^\d{4}$/.test(pin);

/** What the person reads when the engine refuses a broker's sign-in, its approval or its removal. */
export function loginErrorMessage(e: unknown, name: string): string {
  return accountErrorCode(e) === 'not_in_preview' ? `${name} aún no está disponible en este espacio.` : FAILED;
}

/** What the person reads when the engine refuses a provider read from its mails. */
export function mailSourceErrorMessage(e: unknown, name: string): string {
  switch (accountErrorCode(e)) {
    case 'not_in_preview':
      return `${name} aún no está disponible en este espacio.`;
    case 'no_mail':
      return `No encontramos correos de ${name} en tus buzones conectados.`;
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
