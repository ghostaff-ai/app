import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

// AGENTS.md rules 1 and 3, held by this test since the repo runs no linter:
//   1. Screens never talk to the database: every query, call, upload and realtime channel is
//      written in @ghostaff/shared/services, and only lib/auth/AuthContext.tsx calls `supabase.auth`.
//      Screens may import the `supabase` client, but only to hand it to a service.
//   3. The service-role key never reaches the app.
// Each check runs first against planted code, so a broken pattern can't pass by matching nothing.

const MOBILE = join(__dirname, '..');
const SHARED = join(MOBILE, '../../packages/shared');
const CODE = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['node_modules', '.expo', 'dist', 'dist-hosted', 'android', 'ios', 'assets', 'google-services']);

function walk(dir: string, exts?: Set<string>): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, exts));
    else if (!exts || exts.has(extname(name))) out.push(p);
  }
  return out;
}

/** Blank out comments, keeping line numbers, so prose about the rules doesn't trip them. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

function lineOf(src: string, index: number): number {
  return src.slice(0, index).split('\n').length;
}

interface Hit {
  line: number;
  text: string;
}

function hits(src: string, re: RegExp, keep: (m: RegExpMatchArray) => boolean = () => true): Hit[] {
  const code = stripComments(src);
  return [...code.matchAll(re)].filter(keep).map((m) => ({ line: lineOf(code, m.index!), text: m[0].replace(/\s+/g, ' ').trim() }));
}

// Rule 1a: sign-in and the session.
const AUTH = /\bsupabase\s*(?:\?\.|\.)\s*auth\b/g;

// Rule 1b: talking to the database or storage on any client. A receiver that is a JS built-in
// (Array.from, Buffer.from …) is not a client.
const DB_CALL = /([\w$]+|\))\s*(?:\?\.|\.)\s*(from|rpc|channel|removeChannel|removeAllChannels)\s*\(|\.\s*storage\s*(?:\?\.|\.)\s*from\s*\(/g;
const NOT_CLIENTS = new Set(['Array', 'Buffer', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Float32Array', 'Object', 'String', 'Set', 'Map', 'Promise']);
const isClientCall = (m: RegExpMatchArray) => !(m[1] && NOT_CLIENTS.has(m[1]));

// Rule 1c: a value (not a type) from supabase-js, e.g. a second createClient.
function valueImportsOfSupabaseJs(src: string): Hit[] {
  const code = stripComments(src);
  const out: Hit[] = [];
  const statement = /import\s+(type\s+)?([^;]*?)\s+from\s+['"]@supabase\/supabase-js['"]|(?:require|import)\s*\(\s*['"]@supabase\/supabase-js['"]\s*\)/g;
  for (const m of code.matchAll(statement)) {
    if (m[1]) continue;
    const clause = m[2];
    if (clause !== undefined) {
      const named = clause.match(/^\{([\s\S]*)\}$/);
      const allTypes = named && named[1]!.split(',').map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith('type '));
      if (allTypes) continue;
    }
    out.push({ line: lineOf(code, m.index!), text: m[0].replace(/\s+/g, ' ').trim() });
  }
  return out;
}

// Rule 3: the key's name, in code, config or docs alike.
const SERVICE_ROLE = /service_role/gi;

function report(rule: string, fix: string, found: Record<string, Hit[]>): string {
  const lines = Object.entries(found).flatMap(([file, hs]) => hs.map((h) => `  ${file}:${h.line}  ${h.text}`));
  return lines.length ? `${rule}\n${lines.join('\n')}\nFix: ${fix}` : '';
}

function scan(files: string[], root: string, find: (src: string) => Hit[], allow: Set<string> = new Set()): Record<string, Hit[]> {
  const found: Record<string, Hit[]> = {};
  for (const f of files) {
    const rel = relative(root, f);
    if (allow.has(rel)) continue;
    const hs = find(readFileSync(f, 'utf8'));
    if (hs.length) found[rel] = hs;
  }
  return found;
}

const appFiles = ['app', 'components', 'lib'].flatMap((d) => walk(join(MOBILE, d), CODE));

describe('the patterns catch what they are meant to', () => {
  it('rule 1a', () => {
    expect(hits('await supabase.auth.signOut();', AUTH)).toHaveLength(1);
    expect(hits('supabase\n  .auth.getSession()', AUTH)).toHaveLength(1);
    expect(hits('// supabase.auth is AuthContext only', AUTH)).toHaveLength(0);
  });
  it('rule 1b', () => {
    expect(hits("await supabase.from('agents').select()", DB_CALL, isClientCall)).toHaveLength(1);
    expect(hits("client\n  .rpc('answer_decision', {})", DB_CALL, isClientCall)).toHaveLength(1);
    expect(hits("supabase.storage.from('files').upload(p, b)", DB_CALL, isClientCall).length).toBeGreaterThan(0);
    expect(hits("supabase.channel('chat').subscribe()", DB_CALL, isClientCall)).toHaveLength(1);
    expect(hits('getClient().from("x")', DB_CALL, isClientCall)).toHaveLength(1);
    expect(hits('Array.from({ length: 3 })', DB_CALL, isClientCall)).toHaveLength(0);
  });
  it('rule 1c', () => {
    expect(valueImportsOfSupabaseJs("import { createClient } from '@supabase/supabase-js';")).toHaveLength(1);
    expect(valueImportsOfSupabaseJs("import { type Session, createClient } from '@supabase/supabase-js';")).toHaveLength(1);
    expect(valueImportsOfSupabaseJs("const s = require('@supabase/supabase-js');")).toHaveLength(1);
    expect(valueImportsOfSupabaseJs("import type { Session } from '@supabase/supabase-js';")).toHaveLength(0);
    expect(valueImportsOfSupabaseJs("import { type Session, type User } from '@supabase/supabase-js';")).toHaveLength(0);
  });
  it('rule 3', () => {
    expect('SUPABASE_SERVICE_ROLE_KEY'.match(SERVICE_ROLE)).toHaveLength(1);
    expect("role: 'service_role'".match(SERVICE_ROLE)).toHaveLength(1);
  });
  it('walks the app', () => {
    expect(appFiles.length).toBeGreaterThan(50);
    expect(appFiles.map((f) => relative(MOBILE, f))).toEqual(expect.arrayContaining(['lib/supabase.ts', 'lib/auth/AuthContext.tsx']));
  });
});

describe('AGENTS.md rule 1: screens never talk to the database', () => {
  it('calls supabase.auth only in lib/auth/AuthContext.tsx', () => {
    const found = scan(appFiles, MOBILE, (s) => hits(s, AUTH), new Set(['lib/auth/AuthContext.tsx']));
    expect(
      report(
        'Rule 1: only lib/auth/AuthContext.tsx calls supabase.auth.',
        'add what you need to AuthContext (useAuth() or an exported function there) and call that.',
        found,
      ),
    ).toBe('');
  });

  it('queries, calls, uploads and subscribes only through @ghostaff/shared/services', () => {
    const found = scan(appFiles, MOBILE, (s) => hits(s, DB_CALL, isClientCall));
    expect(
      report(
        'Rule 1: the app calls .from / .rpc / .storage / .channel on no Supabase client.',
        'write the query as a function in packages/shared/src/services/ that takes the client, and call that with `supabase`.',
        found,
      ),
    ).toBe('');
  });

  it('imports only types from @supabase/supabase-js, outside lib/supabase.ts', () => {
    const found = scan(appFiles, MOBILE, valueImportsOfSupabaseJs, new Set(['lib/supabase.ts']));
    expect(
      report(
        'Rule 1: lib/supabase.ts makes the one client; elsewhere supabase-js gives only types.',
        "use `import type { … } from '@supabase/supabase-js'`, and import the client from '@/lib/supabase'.",
        found,
      ),
    ).toBe('');
  });
});

describe('AGENTS.md rule 3: the service-role key never reaches the app', () => {
  it('is named nowhere in apps/mobile or packages/shared', () => {
    const files = [...walk(MOBILE), ...walk(SHARED)];
    const found: Record<string, Hit[]> = {};
    for (const f of files) {
      if (f === __filename) continue; // its own patterns
      if (!CODE.has(extname(f)) && !/\.(json|md|env\.example|example)$|^\.env/.test(f.split('/').pop()!)) continue;
      const src = readFileSync(f, 'utf8');
      const hs = [...src.matchAll(SERVICE_ROLE)].map((m) => ({ line: lineOf(src, m.index!), text: m[0] }));
      if (hs.length) found[relative(join(MOBILE, '../..'), f)] = hs;
    }
    expect(
      report(
        'Rule 3: the service-role key is for apps/sync and apps/engine only, from their environment.',
        'do the privileged work in a security definer function (supabase/migrations) or in apps/engine, and call that.',
        found,
      ),
    ).toBe('');
  });
});
