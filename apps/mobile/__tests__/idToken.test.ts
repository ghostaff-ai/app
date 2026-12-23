import type { User } from '@supabase/supabase-js';
import { isTokenOf } from '@/lib/auth/idToken';

const token = (claims: object) => `x.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.y`;
const ana = { email: 'ana@example.com', identities: [{ provider: 'google', identity_data: { sub: 'g-1' } }] } as unknown as User;

// Proving who you are before deleting your account: another person's Google or Apple would open their session.
describe('whose ID token it is', () => {
  it('is theirs by the identity they came in with, or by their email', () => {
    expect(isTokenOf(token({ sub: 'g-1', email: 'otra@example.com' }), 'google', ana)).toBe(true);
    expect(isTokenOf(token({ sub: 'a-9', email: 'Ana@Example.com' }), 'apple', ana)).toBe(true);
  });

  it('is not when neither is, nor when it can’t be read', () => {
    expect(isTokenOf(token({ sub: 'g-2', email: 'bea@example.com' }), 'google', ana)).toBe(false);
    expect(isTokenOf(token({ sub: 'g-1' }), 'apple', ana)).toBe(false);
    expect(isTokenOf(token({}), 'google', { identities: [{ provider: 'google', identity_data: {} }] } as unknown as User)).toBe(false);
    expect(isTokenOf('nada', 'google', ana)).toBe(false);
  });
});
