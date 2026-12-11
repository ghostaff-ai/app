import type { AccountConnectResult, Connection } from '@ghostaff/shared';
import { accountErrorCode, accountErrorMessage } from './connections';
import { MONTHS_LONG } from './format';

// What Conexiones › Banco says and how it orders the banks (docs/plans/ongoing/personal-finance.md). One place for
// the page and an agent's card in the chat, which both connect a bank with the same picker (BankPicker).

/** The banks most people here use, first in the picker when Enable Banking lists them. */
const USUAL_BANKS = ['CaixaBank', 'imagin', 'Revolut'];

/** The usual banks first, in that order, then the rest by name. */
export function banksInOrder(names: readonly string[]): string[] {
  const usual = USUAL_BANKS.filter((b) => names.includes(b));
  const rest = names.filter((n) => !USUAL_BANKS.includes(n)).sort((a, b) => a.localeCompare(b, 'es'));
  return [...usual, ...rest];
}

const folded = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('es')
    .trim();

/** The banks whose name holds what was typed, whatever its case or accents; all of them for an empty search. */
export function matchBanks(names: readonly string[], search: string): string[] {
  const q = folded(search);
  return q ? names.filter((n) => folded(n).includes(q)) : [...names];
}

/** «Caduca el 3 de marzo», or «Caducó el …» once past; null when the date is missing or unreadable. */
export function bankExpiry(validUntil: string | undefined, now = new Date()): string | null {
  const at = validUntil ? new Date(validUntil) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  const day = `${at.getDate()} de ${MONTHS_LONG[at.getMonth()]}`;
  return at.getTime() > now.getTime() ? `Caduca el ${day}` : `Caducó el ${day}`;
}

/** A bank's accounts as the app shows them: each one's label, never more. */
export function bankAccountLabels(bank: Pick<Connection, 'settings'>): string[] {
  const accounts: unknown = bank.settings.accounts;
  if (!Array.isArray(accounts)) return [];
  return accounts.flatMap((a: unknown) => {
    const label = (a as { label?: unknown } | null)?.label;
    return typeof label === 'string' && label ? [label] : [];
  });
}

const BANK_FAILED = 'No se pudo conectar el banco. Inténtalo otra vez.';

/** What the person reads once a bank's sign-in ends. */
export function bankResultMessage(result: AccountConnectResult): { text: string; ok: boolean } {
  switch (result) {
    case 'ok':
      // An explicit-grant connector: no agent sees it until an owner gives it (its Ajustes, or its card in a chat).
      return { text: 'Conectado. Para que un agente lo vea, dáselo en sus ajustes.', ok: true };
    case 'denied':
      return { text: 'Has cancelado la conexión con el banco.', ok: false };
    default:
      return { text: BANK_FAILED, ok: false };
  }
}

/** What the person reads when the engine refuses a bank (listing, starting or finishing its connect). */
export function bankErrorMessage(e: unknown): string {
  switch (accountErrorCode(e)) {
    // Outside the preview, or the engine without Enable Banking's app: the same for whoever reads it.
    case 'not_in_preview':
    case 'provider_not_configured':
      return 'Los bancos aún no están disponibles en este espacio.';
    case 'provider_unavailable':
    case 'not_owner':
    case 'unauthorized':
    case 'not_configured':
    case 'unreachable':
    case 'popup_blocked':
    case 'not_yours':
    case 'not_found':
      return accountErrorMessage(e);
    default:
      return BANK_FAILED;
  }
}
