// The web of a run on our own harness (docs/plans/ongoing/own-harness.md, «Web search on our loop»): what the engine
// allows it, and what root keeps of it while the harness works. The harness says each search and each page as it ends
// (`webEvent`, a line of its stream); root adds them up, so a run that pauses, moves to another account or is stopped
// halfway keeps its count and is charged for what it searched. An agent without `Bash` can change neither; one with it
// runs as the same user as the harness and could write such a line itself, so root takes no more than the run's limits.

import { createHash } from 'node:crypto';
import type { SearchUse } from '@ghostaff/harness';
import { addTokens, tokensFromUsage } from '@ghostaff/shared';
import { asUsage } from './usage';

/** What the engine sends (RunSpec.web); a run without it has no search. */
export interface WebSpec {
  /** The most searches and pages of the whole run, pauses included. */
  searches: number;
  pages: number;
  /** Links people wrote for it: in the conversation, the agent's definition or the routine. */
  links: string[];
  /** Whether nothing of the run was done before: only then are its clones as the run found them. */
  first: boolean;
}

/** What it has done, kept across pauses (the saved state's manifest). */
export interface WebState {
  searched: number;
  opened: number;
  /**
   * The addresses it may open besides `links`, as `keyOf`: those in its clones before it wrote anything, and those its
   * searches returned. Listed by root and not looked up in the clone later: git obeys the clone's own configuration,
   * which the agent can write.
   */
  given: string[];
}

/** The file root writes for each harness it starts. */
export interface WebFile extends WebState {
  searches: number;
  pages: number;
  links: string[];
}

export const MAX_LINKS = 500;
/** At 19 bytes each in the manifest, which is read up to 1 MB. */
export const MAX_GIVEN = 40_000;
const MAX_FOUND = 5_000;
const MAX_URL = 2_000;
/** Each request asks its maker for one search. */
const MAX_CHARGED = 5;

/** An address as it is compared: whole, without what stays in the browser (`#…`). Null when it is not a web one. */
export function canonical(url: string): string | null {
  const u = URL.parse(url.trim());
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  u.hash = '';
  return u.href.replace(/%[0-9a-f]{2}/gi, (c) => c.toUpperCase());
}

/** What often ends an address in a table, a list or a quotation, though an address may hold it: both readings count. */
const MAY_END = /[\],|”“…]/;

/** The addresses written in a text, each with and without the punctuation that follows it. */
export function addressesIn(text: string): Set<string> {
  const all = new Set<string>();
  for (const [whole] of text.matchAll(/https?:\/\/[^\s<>"`]+/gi)) {
    // `[https://a.es](https://a.es)` and `https://a.es,https://b.es` are one run of characters each.
    const runs = [whole, ...whole.split(/(?=https?:\/\/)/i)].flatMap((r) => [r, r.split(MAY_END)[0]!]);
    for (let url of new Set(runs.flatMap((r) => [r, r.replaceAll('&amp;', '&')]))) {
      for (;;) {
        const c = canonical(url);
        if (c) all.add(c);
        if (!/[.,;:!?»)\]}'*_|\\]$/.test(url)) break;
        url = url.slice(0, -1);
      }
    }
  }
  return all;
}

/** git's arguments that print every address in a clone's commit. */
export const ADDRESS_GREP = ['grep', '-hIoE', '-e', 'https?://[^[:space:]<>"`]+', 'HEAD', '--'];

/** A canonical address as the lists keep it: a run's record can hold tens of thousands. */
export const keyOf = (address: string): string => createHash('sha256').update(address).digest('base64url').slice(0, 16);

/** The keys of addresses that are whole on their own, such as a search's. */
export const keysOf = (urls: string[]): string[] => urls.flatMap((u) => canonical(u) ?? []).map(keyOf);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isCount = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const urls = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string' && u.length <= MAX_URL).slice(0, max) : []);

export function isWebSpec(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  return isObject(v) && isCount(v.searches, 1_000) && isCount(v.pages, 1_000) && typeof v.first === 'boolean' && Array.isArray(v.links) && v.links.length <= MAX_LINKS && v.links.every((l) => typeof l === 'string' && l.length <= MAX_URL);
}

/** The state as a manifest keeps it; null when there is none or it does not read. */
export function webStateFrom(v: unknown): WebState | null {
  if (!isObject(v) || !isCount(v.searched, 1e6) || !isCount(v.opened, 1e6) || !Array.isArray(v.given)) return null;
  return { searched: v.searched, opened: v.opened, given: v.given.filter((k): k is string => typeof k === 'string' && /^[\w-]{16}$/.test(k)).slice(-MAX_GIVEN) };
}

export type WebDid = { did: 'page' } | { did: 'search'; use: SearchUse | null; found: string[] };

/** A line of the harness's stream for one page opened or one search made, well or badly. */
export const webEvent = (d: WebDid): Record<string, unknown> => ({
  type: 'system',
  subtype: 'web',
  did: d.did,
  ...(d.did === 'search' ? { found: d.found, ...(d.use ? { model: d.use.model, searches: d.use.searches, usage: asUsage(d.use.tokens) } : {}) } : {}),
});

/** Root's count. `used` is of this execution alone: an earlier one reported its own. */
export function webTracker(start: WebState, most: Pick<WebSpec, 'searches' | 'pages'>): { state: WebState; used(): SearchUse | null; line(line: string): void } {
  const state: WebState = { ...start, given: start.given.slice(-MAX_GIVEN) };
  let used: SearchUse | null = null;
  return {
    state,
    used: () => used,
    line(line) {
      if (!line.includes('"subtype":"web"')) return;
      let e: unknown;
      try {
        e = JSON.parse(line);
      } catch {
        return;
      }
      if (!isObject(e) || e.type !== 'system' || e.subtype !== 'web') return;
      if (e.did === 'page' && state.opened < most.pages) state.opened++;
      if (e.did !== 'search' || state.searched >= most.searches) return;
      state.searched++;
      state.given = [...new Set([...state.given, ...keysOf(urls(e.found, MAX_FOUND))])].slice(-MAX_GIVEN);
      if (typeof e.model !== 'string') return;
      const tokens = tokensFromUsage(e.usage);
      const searches = isCount(e.searches, MAX_CHARGED) ? e.searches : 0;
      used = { model: e.model, tokens: used ? addTokens(used.tokens, tokens) : tokens, searches: (used?.searches ?? 0) + searches };
    },
  };
}
