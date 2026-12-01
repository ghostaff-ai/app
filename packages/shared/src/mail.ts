// Mailboxes read over IMAP (docs/plans/ongoing/mail-from-direccion.md): what
// the engine and the app share about them. Each mailbox is one connection of
// the `correo` card, its password in the engine's vault and never here.

/** Who hosts a mailbox: the steps to get its password depend on it. */
export const MAIL_PROVIDERS = ['gmail', 'workspace', 'icloud', 'yahoo', 'other'] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

/** A mailbox connection's `settings`: where its server is. Nothing secret. */
export interface MailboxSettings {
  host: string;
  port: number;
  /** The IMAP user: the address, unless the host says otherwise. */
  user: string;
  provider: MailProvider;
}

/**
 * Where a mailbox's server is, as the engine found it from the address
 * (GET /connections/mailboxes/server): `found` with the server, `microsoft`
 * when the address is Outlook's (Microsoft takes no passwords for IMAP there,
 * so it is the Microsoft 365 card), `unknown` when the person has to say.
 */
export type MailServerLookup =
  | { result: 'found'; server: MailboxSettings }
  | { result: 'microsoft' }
  | { result: 'unknown' };

/** What the app sends the engine to connect a mailbox; the server only when the lookup could not find it. */
export interface ConnectMailboxInput {
  orgId: string;
  address: string;
  password: string;
  server?: { host: string; port: number; user?: string };
}

/** The steps to get a password a mailbox takes, with the provider's own page. Links only from this table. */
export const MAIL_PROVIDER_GUIDES: Record<MailProvider, { name: string; steps: string; link?: { label: string; url: string } }> = {
  gmail: {
    name: 'Gmail',
    steps:
      'Google no deja usar tu contraseña normal: crea una contraseña de aplicación (16 letras) y pégala aquí. Necesitas tener activada la verificación en dos pasos.',
    link: { label: 'Crear la contraseña de aplicación', url: 'https://myaccount.google.com/apppasswords' },
  },
  workspace: {
    name: 'Google Workspace',
    steps:
      'Crea una contraseña de aplicación (16 letras) en tu cuenta de Google y pégala aquí. Necesitas la verificación en dos pasos; si no te deja, quien administra el dominio las tiene desactivadas.',
    link: { label: 'Crear la contraseña de aplicación', url: 'https://myaccount.google.com/apppasswords' },
  },
  icloud: {
    name: 'iCloud',
    steps: 'Apple no deja usar tu contraseña normal: crea una contraseña para apps en tu cuenta de Apple (Inicio de sesión y seguridad) y pégala aquí.',
    link: { label: 'Abrir tu cuenta de Apple', url: 'https://account.apple.com' },
  },
  yahoo: {
    name: 'Yahoo',
    steps: 'Yahoo no deja usar tu contraseña normal: genera una contraseña de aplicación en la seguridad de tu cuenta y pégala aquí.',
    link: { label: 'Abrir la seguridad de tu cuenta', url: 'https://login.yahoo.com/account/security' },
  },
  other: {
    name: 'tu correo',
    steps: 'Usa la contraseña del buzón. Si tu proveedor ofrece contraseñas de aplicación, mejor una de esas: la puedes quitar sin cambiar la tuya.',
  },
};

/** What revoking the password looks like, for the mailbox's page. */
export const MAIL_REVOKE: Partial<Record<MailProvider, string>> = {
  gmail: 'Puedes quitarle el acceso cuando quieras borrando la contraseña de aplicación en myaccount.google.com/apppasswords.',
  workspace: 'Puedes quitarle el acceso cuando quieras borrando la contraseña de aplicación en myaccount.google.com/apppasswords.',
  icloud: 'Puedes quitarle el acceso cuando quieras revocando la contraseña para apps en account.apple.com.',
  yahoo: 'Puedes quitarle el acceso cuando quieras borrando la contraseña de aplicación en la seguridad de tu cuenta de Yahoo.',
};

/** A plausible address, lowercased and trimmed; null when it is not one. */
export function mailAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const a = raw.trim().toLowerCase();
  return a.length <= 80 && /^[^\s@"<>()\[\],;:\\]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(a) ? a : null;
}
