#!/usr/bin/env node
// Everyone in a seeded company has said yes to the AI getting their data (docs/plans/ongoing/public-release.md), so its
// flows open on the tabs. Straight into the local Supabase (SERVICE_ROLE_KEY); safe to run again.
//
//   node scripts/e2e/agreed.mjs <company slug>
const [slug] = process.argv.slice(2);
const base = `${process.env.SUPABASE_URL || 'http://127.0.0.1:54321'}/rest/v1`;
const key = process.env.SERVICE_ROLE_KEY;
if (!slug || !key) throw new Error('usage: SERVICE_ROLE_KEY=… agreed.mjs <company slug>');
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

const res = await fetch(`${base}/memberships?select=user_id,organizations!inner(slug)&organizations.slug=eq.${encodeURIComponent(slug)}`, { headers });
if (!res.ok) throw new Error(`Could not read who is in ${slug}: ${res.status} ${await res.text()}`);
const people = await res.json();
if (!people.length) throw new Error(`Nobody is in ${slug}`);
// Version 1000, the highest the table takes: whatever today's words are.
const kept = await fetch(`${base}/ai_consents`, {
  method: 'POST',
  headers: { ...headers, Prefer: 'resolution=merge-duplicates' },
  body: JSON.stringify(people.map((p) => ({ user_id: p.user_id, version: 1000 }))),
});
if (!kept.ok) throw new Error(`Could not keep their yes: ${kept.status} ${await kept.text()}`);
