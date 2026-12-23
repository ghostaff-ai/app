// Trying a key with its maker before it is kept (docs/plans/ongoing/secrets-from-the-app.md, slice 3): only
// makers with a free, read-only call that says whether the key itself is wrong. A key the maker turns down is
// not stored, and the person hears it at once instead of an agent failing on its next run. Anything else (a
// key we have no call for, a maker that is down, a key limited to other permissions) is stored unchecked.
//
// The value goes only to the maker's own API, in a header; it is never logged or sent back.

import { log } from './log';

export type KeyVerdict = 'ok' | 'refused' | 'unchecked';

/** Which maker a key is for: its maker id says so alone; without one, its name and what a person called it. */
export type CheckableMaker = 'elevenlabs' | 'meta';

/** What the engine knows about a key to try it: never its owner, only its words. */
export interface KeyFacts {
  maker: string | null;
  name: string;
  label: string;
}

export type KeyCheck = (key: KeyFacts, value: string) => Promise<KeyVerdict>;

/** The makers we can try a key with, by name. */
export const MAKER_NAMES: Record<CheckableMaker, string> = { elevenlabs: 'ElevenLabs', meta: 'Meta' };

const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

export function checkableMaker(key: KeyFacts): CheckableMaker | null {
  const all = (key.maker ? [key.maker] : [key.name, key.label]).flatMap(words);
  const joined = all.join(' ');
  if (all.includes('elevenlabs') || joined.includes('eleven labs')) return 'elevenlabs';
  if (all.includes('meta') || all.includes('facebook') || all.includes('instagram')) return 'meta';
  return null;
}

const TIMEOUT_MS = 5000;

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * ElevenLabs: GET /v1/user. Only `invalid_api_key` is a wrong key: a key limited to other permissions answers
 * 401 `missing_permissions`, and is a good key for what it was made for.
 */
async function elevenlabs(fetcher: typeof fetch, value: string): Promise<KeyVerdict> {
  const res = await fetcher('https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': value }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.ok) return 'ok';
  const body = (await readJson(res)) as { detail?: { status?: unknown } } | null;
  return res.status === 401 && body?.detail?.status === 'invalid_api_key' ? 'refused' : 'unchecked';
}

/** Meta's Graph API: GET /me with the token as a bearer. Error 190 is a token that is wrong or expired. */
async function meta(fetcher: typeof fetch, value: string): Promise<KeyVerdict> {
  const res = await fetcher('https://graph.facebook.com/me', { headers: { Authorization: `Bearer ${value}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.ok) return 'ok';
  const body = (await readJson(res)) as { error?: { code?: unknown } } | null;
  return body?.error?.code === 190 ? 'refused' : 'unchecked';
}

/** The check the engine runs, over this fetch. A failed call is logged by kind only and stores the key unchecked. */
export function makerKeyCheck(fetcher: typeof fetch = fetch): KeyCheck {
  return async (key, value) => {
    const maker = checkableMaker(key);
    if (!maker) return 'unchecked';
    try {
      return maker === 'elevenlabs' ? await elevenlabs(fetcher, value) : await meta(fetcher, value);
    } catch (e) {
      log.warn('engine.orgSecret.check.failed', { maker, kind: e instanceof Error ? e.name : typeof e });
      return 'unchecked';
    }
  };
}
