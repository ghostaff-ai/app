import { describeError } from '@ghostaff/shared';
// Supabase's auth errors, said in words the person can act on.

/** The person closed the Google or Apple sheet: not an error to show. */
export class SignInCancelled extends Error {
  constructor() {
    super('sign-in cancelled');
    this.name = 'SignInCancelled';
  }
}

/** They proved who they are with another person's Google or Apple account. */
export class WrongAccount extends Error {
  constructor() {
    super('another account');
    this.name = 'WrongAccount';
  }
}

export function friendlyAuthError(e: unknown): string {
  if (e instanceof SignInCancelled) return '';
  if (e instanceof WrongAccount) return 'Esa es otra cuenta. Elige la tuya.';
  const msg = e instanceof Error ? e.message : String(e);
  if (/signups not allowed|user not found/i.test(msg)) return 'Ahora mismo no se pueden crear cuentas nuevas. Prueba más tarde.';
  if (/provider is not enabled|unsupported provider|unacceptable audience/i.test(msg)) return 'Esta forma de entrar aún no funciona aquí. Entra con tu correo.';
  if (/expired|invalid/i.test(msg)) return 'El código no vale o ha caducado. Pide otro.';
  // "For security purposes, you can only request this after 42 seconds": asked for a new code too soon.
  if (/rate limit|too many|security purposes/i.test(msg)) return 'Demasiados intentos. Espera un minuto y vuelve a probar.';
  return describeError(e).text;
}
