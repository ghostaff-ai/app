import { withTimeout } from '@ghostaff/shared';
import { forgetDevice } from '@ghostaff/shared/services';
import type { Session, User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Linking from 'expo-linking';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { clearCache, setCacheOwner } from '../cache';
import { googleClientIds } from '../env';
import { clearRegisteredToken, registeredToken } from '../push/registeredToken';
import { storedSession, supabase } from '../supabase';
import { noteSignedIn } from './asThePerson';
import { SignInCancelled, WrongAccount } from './errors';
import { isTokenOf } from './idToken';
import { makeNonce } from './nonce';

// The auth boundary: the only file that calls `supabase.auth`. Three ways in,
// all landing on the same account when the email is the same (Supabase links
// identities by verified email):
//
// - Google: the phone's own account sheet in a real build; Google's button and
//   One Tap on the web (components/auth/GoogleButton.web.tsx hands us the
//   token); a browser window in Expo Go, which carries no native module.
// - Apple, on iPhone: the system sheet.
// - A 6-digit code by email, the same everywhere.
//
// The first sign-in also creates the account: anyone can sign up, and what
// they see is decided by the organisations they create or are invited to.

interface AuthValue {
  session: Session | null;
  /** True until the stored session has been read. */
  loading: boolean;
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  /**
   * Google on a phone: the native sheet, or a browser window in Expo Go. `again`, here and below: the person who
   * is in proves it is them, so another account is refused (WrongAccount) before it opens a session.
   */
  signInWithGoogle: (again?: boolean) => Promise<void>;
  /** Google on the web: the ID token its button hands back, with the raw nonce it was given hashed. */
  signInWithGoogleIdToken: (idToken: string, rawNonce: string, again?: boolean) => Promise<void>;
  /** iPhone only. */
  signInWithApple: (again?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  /** Ends the person's sessions everywhere but here. */
  signOutElsewhere: () => Promise<void>;
  /** A person's own tool (Claude Code…) asking to sign in as them (Supabase's OAuth server): who asks, or, if already approved, where to send them back. */
  outsideRequest: (authorizationId: string) => Promise<OutsideRequest>;
  /** Allows or refuses that request; returns the address to send the browser back to the tool. */
  answerOutsideRequest: (authorizationId: string, allow: boolean) => Promise<string>;
}

export type OutsideRequest = { kind: 'ask'; client: string } | { kind: 'done'; redirectUrl: string };

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    let answered = false;
    const show = (s: Session | null) => {
      setCacheOwner(s?.user.id ?? null);
      noteSignedIn(!!s);
      // A browser tab shown again announces the same session as a new object: nothing to redraw. A renewed token differs.
      setSession((now) => (JSON.stringify(now) === JSON.stringify(s) ? now : s));
      setLoading(false);
    };
    // The session kept on the device lets the app in at once. supabase-js renews a token over an hour old before
    // saying there is a session, a wait on every launch after a while away; each request still waits for the new
    // token (accessToken), and if the server refuses to renew it, the person is out (SIGNED_OUT).
    void storedSession().then((kept) => {
      if (alive && !answered && kept) show(kept);
    });
    void supabase.auth.getSession().then(async ({ data, error }) => {
      // Not renewed for lack of an answer (offline), the session is still kept, and the person still in.
      const s = data.session ?? (error ? await storedSession() : null);
      if (!alive || answered) return;
      answered = true;
      show(s);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      // The first event repeats what getSession says above, but offline it says «nobody».
      if (event === 'INITIAL_SESSION') return;
      answered = true;
      show(s);
    });
    // On a phone, refresh the session only while the app is in front.
    const front =
      Platform.OS === 'web'
        ? null
        : AppState.addEventListener('change', (state) => {
            if (state === 'active') supabase.auth.startAutoRefresh();
            else supabase.auth.stopAutoRefresh();
          });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
      front?.remove();
    };
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      session,
      loading,
      async sendCode(email) {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim().toLowerCase(),
          options: { shouldCreateUser: true },
        });
        if (error) throw error;
      },
      async verifyCode(email, code) {
        const { error } = await supabase.auth.verifyOtp({
          email: email.trim().toLowerCase(),
          token: code.trim(),
          type: 'email',
        });
        if (error) throw error;
      },
      signInWithGoogle: (again) => (isExpoGo ? googleInBrowser() : googleNative(again ? session?.user : undefined)),
      async signInWithGoogleIdToken(idToken, rawNonce, again) {
        if (again) mustBeOf(session?.user, 'google', idToken);
        const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: rawNonce });
        if (error) throw error;
      },
      signInWithApple: (again) => apple(again ? session?.user : undefined),
      async signOut() {
        // This phone stops getting the person's pushes, asked while the session
        // still says whose it is. Failing or stalling (offline) never keeps
        // anyone signed in: it gets a few seconds, then sign-out goes on.
        await withTimeout(FORGET_DEVICE_MS, forgetThisPhone()).catch(() => undefined);
        if (!isExpoGo && Platform.OS !== 'web') {
          // Forget the Google account too, so the next sign-in offers the choice again.
          await nativeGoogle()
            .GoogleSignin.signOut()
            .catch(() => undefined);
        }
        // This device only: supabase-js's default ends every session of the person, and a
        // sign-out on the web left the phone with a token the engine refused (2026-12-11).
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
        // What this person's screens read stays on the phone until they sign out (cache.ts).
        await clearCache().catch(() => undefined);
      },
      async signOutElsewhere() {
        const { error } = await supabase.auth.signOut({ scope: 'others' });
        if (error) throw error;
      },
      async outsideRequest(authorizationId) {
        const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
        if (error) throw error;
        return 'authorization_id' in data ? { kind: 'ask', client: data.client.name } : { kind: 'done', redirectUrl: data.redirect_url };
      },
      async answerOutsideRequest(authorizationId, allow) {
        const options = { skipBrowserRedirect: true };
        const { data, error } = allow
          ? await supabase.auth.oauth.approveAuthorization(authorizationId, options)
          : await supabase.auth.oauth.denyAuthorization(authorizationId, options);
        if (error) throw error;
        return data.redirect_url;
      },
    }),
    [session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * The signed-in person's access token as it is now, for the engine (EngineAccess.token): asked of
 * supabase-js on every call, which reads the stored session (the share extension may have refreshed
 * it there without a word to this app) and refreshes it first when it is about to expire. Never
 * `session.access_token`: that is a copy, and it stays expired when the refresh happened elsewhere.
 */
export async function accessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('No hay sesión: vuelve a entrar.');
  return token;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export const FORGET_DEVICE_MS = 3000;

// The token this phone registered, not one read now: once notifications are
// off in the phone's settings it can't be read, and its row would stay with
// this person.
async function forgetThisPhone(): Promise<void> {
  const token = await registeredToken();
  if (!token) return;
  await forgetDevice(supabase, token);
  await clearRegisteredToken();
}

/** Asked before the token opens a session: afterwards it would already be the other person's. */
function mustBeOf(user: User | undefined, provider: 'google' | 'apple', idToken: string): void {
  if (!user || !isTokenOf(idToken, provider, user)) throw new WrongAccount();
}

// Loaded on first use, never at import: the module looks its native half up
// when it loads and throws where there is none (Expo Go, the web, tests).
function nativeGoogle(): typeof import('@react-native-google-signin/google-signin') {
  const mod = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
  mod.GoogleSignin.configure({ webClientId: googleClientIds.webClientId, iosClientId: googleClientIds.iosClientId || undefined });
  return mod;
}

// The free Google Sign-In SDK cannot be given a nonce, so the ID token is
// checked against our client ids only (skip_nonce_check in Supabase's Google
// provider). The web passes one.
async function googleNative(mustBe?: User) {
  const { GoogleSignin, isCancelledResponse, isErrorWithCode, statusCodes } = nativeGoogle();
  try {
    if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Forgotten first when they prove it is them: Android answers with the account it remembers, without asking,
    // and a wrong one picked once would come back every time.
    if (mustBe) await GoogleSignin.signOut();
    const res = await GoogleSignin.signIn();
    if (isCancelledResponse(res)) throw new SignInCancelled();
    const token = res.data.idToken;
    if (!token) throw new Error('Google no ha devuelto la identificación. Prueba otra vez.');
    if (mustBe) mustBeOf(mustBe, 'google', token);
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token });
    if (error) throw error;
  } catch (e) {
    if (isErrorWithCode(e) && (e.code === statusCodes.SIGN_IN_CANCELLED || e.code === statusCodes.IN_PROGRESS)) {
      throw new SignInCancelled();
    }
    throw e;
  }
}

// Expo Go: Supabase's own OAuth page in an in-app browser, back to the app
// with a one-time code (PKCE) that becomes the session.
async function googleInBrowser() {
  const WebBrowser = await import('expo-web-browser');
  const redirectTo = Linking.createURL('entrar');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error) throw error;
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') throw new SignInCancelled();
  const params = Linking.parse(res.url).queryParams ?? {};
  const code = typeof params.code === 'string' ? params.code : null;
  if (!code) throw new Error(typeof params.error_description === 'string' ? params.error_description : 'No se ha podido entrar con Google.');
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error) throw exchanged.error;
}

async function apple(mustBe?: User) {
  const nonce = await makeNonce();
  let credential: Awaited<ReturnType<typeof AppleAuthentication.signInAsync>>;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: nonce.hashed,
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new SignInCancelled();
    throw e;
  }
  if (!credential.identityToken) throw new Error('Apple no ha devuelto la identificación. Prueba otra vez.');
  if (mustBe) mustBeOf(mustBe, 'apple', credential.identityToken);
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce: nonce.raw });
  if (error) throw error;
  // Apple gives the name only the first time, and never inside the token: keep
  // it so the welcome screen can offer it.
  const fullName = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
  if (fullName) await supabase.auth.updateUser({ data: { full_name: fullName } });
}
