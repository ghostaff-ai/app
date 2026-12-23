import type { User } from '@supabase/supabase-js';

// Whether a Google or Apple ID token is the signed-in person's own. The token is only read here, to stop
// a wrong pick early; Supabase checks its signature when it opens the session.

export function isTokenOf(idToken: string, provider: 'google' | 'apple', user: User): boolean {
  const claims = claimsOf(idToken);
  if (!claims) return false;
  if (user.identities?.some((i) => !!claims.sub && i.provider === provider && i.identity_data?.sub === claims.sub)) return true;
  // The same verified email is the same Ghostaff account, though they never came in this way before.
  return !!user.email && claims.email?.toLowerCase() === user.email.toLowerCase();
}

function claimsOf(idToken: string): { sub?: string; email?: string } | null {
  try {
    const body = idToken.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(body.padEnd(Math.ceil(body.length / 4) * 4, '='))) as { sub?: string; email?: string };
  } catch {
    return null;
  }
}
