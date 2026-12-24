// Someone signed in never asks the database as nobody. When their token can't be renewed (no network, or the auth
// server is down) supabase-js sends the request with the app's public key instead, and row-level security answers
// it with nothing: an empty list that would replace what the app kept, as if they had no organisation. Such a request
// fails here as one without network does, so the screen keeps what it had and says so.

let signedIn = false;

/** Whether someone is in: said by AuthContext as it changes. */
export function noteSignedIn(yes: boolean): void {
  signedIn = yes;
}

/** `fetch` for the Supabase client; the auth server's own calls go through, as they renew the token. */
export function asThePerson(send: typeof fetch, anonKey: string): typeof fetch {
  return (input, init) => {
    const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const asNobody = new Headers(init?.headers).get('Authorization') === `Bearer ${anonKey}`;
    if (signedIn && asNobody && !address.includes('/auth/v1/')) return Promise.reject(new TypeError('Network request failed'));
    return send(input, init);
  };
}
