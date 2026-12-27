import { Platform } from 'react-native';

// Where someone was going when a step of the way in stopped them: signing in, their name, a space, an AI account
// (docs/plans/ideas/entry-flows.md). A link opened then is kept until its screen can open, and opened once. Kept in
// memory and, on the web, in the tab's session storage, which outlives a sign-in that leaves the page and comes back.
// It is one person's: signing out forgets it, and nobody else follows it. With no guard in the way the router opens
// the link by itself, and nothing here opens it again.

/** How far in the person is. `loading`: signed in, their steps not read yet. `closing`: their account is being deleted. */
export type Stage = 'out' | 'loading' | 'closing' | 'unnamed' | 'named' | 'in';

const RANK: Record<Stage, number> = { out: 0, loading: 0, closing: 0, unnamed: 1, named: 2, in: 3 };

/** The screens a link opens, by the first part of their path. Any other address is not followed (openedLink.test.ts holds this to app/(app)). */
const SCREENS = new Set([
  'a-su-cargo', 'acceso', 'agente', 'archivos', 'autonomia', 'bandeja', 'borrar-cuenta', 'cerebro', 'chat', 'conversacion',
  'decision', 'decisiones', 'empresa', 'fondo', 'general', 'guia', 'herramientas', 'horario', 'importar-chat', 'info', 'invitar',
  'memoria', 'navegador', 'nuevo-agente', 'organizaciones', 'persona', 'personas', 'plan', 'programa', 'responsable',
  'tarea-programada', 'tareas-programadas', 'unirme',
]);

/** Those open before the tabs are, as in app/(app)/_layout.tsx: an invitation is for someone with no space yet. */
const OPENS_AT: Record<string, Stage> = { 'borrar-cuenta': 'unnamed', unirme: 'named' };

/** What a screen reads from its address. The rest is dropped: a sign-in's code or a token is never kept. */
const PARAMS = new Set(['agent', 'chat', 'comentario', 'draft', 'episodio', 'hito', 'id', 'm', 'name', 'seccion', 'thread', 'ver']);

const MAX_LENGTH = 1000;
/** Longer than a sign-in and the first steps take; after it, the person has moved on. */
export const LINK_LIVES_MS = 60 * 60_000;
const STORAGE_KEY = 'ghostaff.openedLink';

const screenOf = (path: string) => path.split(/[/?]/)[1] ?? '';

/** `address` (a path and its query) as a path of a screen of ours, only with what the screen reads; null for anything else. */
export function linkPath(address: string): string | null {
  if (address.length > MAX_LENGTH || !address.startsWith('/') || address.startsWith('//') || /[\\\s\p{Cc}]/u.test(address)) return null;
  const [path = '', query = ''] = address.split('#')[0]!.split(/\?(.*)/s);
  const parts = path.split('/').filter(Boolean);
  try {
    if (parts.some((p) => /^\.{1,2}$|[/\\\p{Cc}]/u.test(decodeURIComponent(p)))) return null;
  } catch {
    return null;
  }
  if (!SCREENS.has(parts[0] ?? '')) return null;
  const kept = [...new URLSearchParams(query)].filter(([k]) => PARAMS.has(k)).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return `/${parts.join('/')}${kept.length ? `?${kept.join('&')}` : ''}`;
}

/** The address inside the app of a URL that opened it: under `base` on the web, after our scheme on a phone. Null for another app's. */
export function addressOf(url: string, web: { origin: string; base: string } | null): string | null {
  if (!web) {
    const ours = /^ghostaff:\/\/\/*(.*)$/is.exec(url);
    return ours ? `/${ours[1]}` : null;
  }
  if (!url.startsWith(`${web.origin}/`)) return null;
  const address = url.slice(web.origin.length);
  const base = web.base.replace(/\/+$/, '');
  if (!base) return address;
  if (!address.startsWith(base)) return null;
  const rest = address.slice(base.length);
  return rest === '' || /^[?#]/.test(rest) ? `/${rest}` : rest.startsWith('/') ? rest : null;
}

export interface OpenedLink {
  path: string;
  /** When it was opened. */
  at: number;
  /** Who it is for, from the moment someone is signed in. */
  owner: string | null;
  /** A step stopped the person, so the router didn't open it. */
  held: boolean;
}

/** What to do with `link` for someone at `stage`: what is left of it, and the path to open now. */
export function passLink(link: OpenedLink | null, stage: Stage, person: string | null, now: number): { link: OpenedLink | null; open: string | null } {
  const gone = { link: null, open: null };
  if (!link || Math.abs(now - link.at) > LINK_LIVES_MS) return gone;
  // Theirs until they sign out; then it is nobody's.
  if (link.owner && link.owner !== person) return gone;
  const mine = { ...link, owner: person };
  if (stage === 'loading') return { link: mine, open: null };
  if (RANK[stage] < RANK[OPENS_AT[screenOf(link.path)] ?? 'in']) return { link: { ...mine, held: true }, open: null };
  return { link: null, open: link.held ? link.path : null };
}

let current: OpenedLink | null = null;
let version = 0;
const listeners = new Set<() => void>();

export const linkVersion = () => version;
export function subscribeToLink(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The app was opened at `address`, or a link arrived while it was open. */
export function linkOpened(address: string, now = Date.now()): void {
  const path = linkPath(address);
  if (path) keep({ path, at: now, owner: null, held: false });
  // Another tool's request to sign in goes back to that tool, not to an earlier link.
  else if (screenOf(address) === 'autorizar') forgetLink();
  else return;
  version++;
  for (const l of listeners) l();
}

/** Where to take the person now that they are at `stage`, once; null when nowhere. */
export function nextLink(stage: Stage, person: string | null, now = Date.now()): string | null {
  const { link, open } = passLink(current, stage, person, now);
  keep(link);
  return open;
}

export const forgetLink = () => keep(null);

function keep(link: OpenedLink | null): void {
  current = link;
  if (Platform.OS !== 'web') return;
  try {
    if (link?.held) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(link));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // A browser that keeps nothing: it lasts as long as the page.
  }
}

/** On the web, what this tab was holding before the page left for a sign-in. */
export function restoreLink(): void {
  if (Platform.OS !== 'web') return;
  try {
    const kept = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<OpenedLink> | null;
    // Read as an address from outside: anything on this origin can write there.
    const path = typeof kept?.path === 'string' ? linkPath(kept.path) : null;
    current = path && typeof kept?.at === 'number' ? { path, at: kept.at, owner: typeof kept.owner === 'string' ? kept.owner : null, held: true } : null;
  } catch {
    current = null;
  }
}
