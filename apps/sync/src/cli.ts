import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  appendHistoryRow,
  applySync,
  markWrittenBack,
  DECISIONS_DIR,
  HISTORY_PATH,
  historyRow,
  readDecision,
  recordIdFromPath,
  writeAnswer,
} from '@ghostaff/shared/record';
import type { DecisionRow } from '@ghostaff/shared/services';
import { agentSecretName, type AgentSecrets, isSecretName } from '@ghostaff/shared/record';
import { readProjectAgents, refreshRow } from './agents';
import { importHealth } from './healthImport';
import { planSync, type RecordFile } from './plan';
import { projectUrlFromKey } from './projectUrl';
import { type ExistingKeyRow, gcloud, putSecret, readSecretValue, registeredRow, storedRow, vaultCreatedAt, vaultProjectFor } from './secrets';

// The record → database job, run by hand until it moves to Cloud Run Jobs.
//
//   pnpm sync:por-decidir --org ordago --record ~/githubs/ordago-app/business [--write-back]
//   pnpm --filter @ghostaff/sync org add-org --slug ordago --name Órdago
//   pnpm --filter @ghostaff/sync org add-member --org ordago --email a@b.c --name Álvaro [--role owner]
//   pnpm --filter @ghostaff/sync org set-record --org ordago --repo ordago-app/business --installation 123
//   pnpm --filter @ghostaff/sync org set-github --org ghostaff --installation 123
//     (the organisation's GitHub App installation, for its agents' other repos, when its record is in our store)
//     (the record connector: from then on the engine syncs it every five minutes)
//   pnpm --filter @ghostaff/sync org add-agents --org ordago --from ~/githubs/ghostaff-ai/agents/proyectos/ordago
//     (Órdago's agents in Equipo, each running as its job; again to refresh them)
//   pnpm --filter @ghostaff/sync org add-agents --org ordago --from … --runner ghostaff --only legal
//     (those agents move to Ghostaff's own runner: task, model, tools, turns and timetable from their yaml;
//     run again, one already there keeps the timetable its people set in the app)
//   … --runner ghostaff --only seo,producto --writes ordago-app/ordago-apps
//     (they may push to those repos, never to main or beta; push_a_main in a yaml lets main through)
//   … --runner ghostaff --only desarrollo --writes ordago-app/ordago-apps --prs ordago-app/ordago-apps
//     (it also handles those repos' pull requests with `gh`, or only reads them and their CI without --writes; the GitHub App needs
//     the permissions, see docs/architecture.md, «Other repos»; a yaml with github_escribe, workflows,
//     relanza_en_push and relanza_en_pr also gives it that repo's CI, «Starting CI for a run»)
//   … --runner ghostaff --only legal --on-demand
//     (the same, without the timetable: it runs only when written to, and its old job keeps the timetable)
//   pnpm --filter @ghostaff/sync org fills-spare --org ordago --only desarrollo [--off]
//     (those agents on our runner take extra runs while the subscription has spare weekly use, or stop:
//     the switch an owner has in the agent's settings, for a founder at a terminal; the engine's spareCredit.ts)
//   pnpm --filter @ghostaff/sync org set-secret --org ordago --name elevenlabs [--label ElevenLabs] [--maker elevenlabs]
//     (an organisation's secret into the vault of the environment the service-role key opens, for the agents
//     whose `secrets` name it; the value at a hidden prompt, or piped on stdin, never as an argument; with
//     gcloud signed in as someone who can write that project's Secret Manager. It writes the key's row too,
//     so it shows in Conexiones › Claves: the same an owner does from the app)
//   pnpm --filter @ghostaff/sync org register-secrets --org ordago [--name elevenlabs --label ElevenLabs --maker elevenlabs]
//     (the rows of secrets the vault already has, for each name the organisation's agents use, or the one
//     named: stored before the rows existed; no value is read or typed)
//   pnpm --filter @ghostaff/sync org import-health --org <personal slug> --provider whoop --dir ~/Desktop/whoop-export/data/<date>
//     (a Whoop export into a personal space's kept health history; again with the same folder changes nothing)
//
// It writes with the service-role key, which bypasses row-level security, so it
// runs only on our machines and in the engine, never in the app. The key comes
// from the environment (apps/sync/.env locally, Secret Manager in the engine).

function supabaseTarget(): { url: string; key: string } {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.SUPABASE_URL || (key ? projectUrlFromKey(key) : null);
  if (!url || !key) {
    throw new Error(
      'Set SUPABASE_SERVICE_ROLE_KEY (`secret env ghostaff-ai/app` for the hosted project), plus SUPABASE_URL for a local one (see apps/sync/.env.example).',
    );
  }
  return { url, key };
}

function admin(): SupabaseClient {
  const { url, key } = supabaseTarget();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function orgBySlug(db: SupabaseClient, slug: string): Promise<string> {
  const { data, error } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle<{ id: string }>();
  if (error) throw error;
  if (!data) throw new Error(`No organisation «${slug}». Create it with: org add-org --slug ${slug} --name …`);
  return data.id;
}

function readRecord(recordPath: string): { files: RecordFile[]; commit: string | null } {
  const dir = join(recordPath, DECISIONS_DIR);
  if (!existsSync(dir)) throw new Error(`${dir} does not exist`);
  const files = readdirSync(dir).flatMap((name) => {
    const id = recordIdFromPath(name);
    return id ? [{ id, yaml: readFileSync(join(dir, name), 'utf8') }] : [];
  });
  let commit: string | null = null;
  try {
    commit = execFileSync('git', ['-C', recordPath, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    // Not a git checkout: fine for a test folder.
  }
  return { files, commit };
}

async function syncPorDecidir(opts: { org: string; record: string; writeBack: boolean }) {
  const db = admin();
  const orgId = await orgBySlug(db, opts.org);
  const { files, commit } = readRecord(opts.record);

  const { data: existing, error } = await db.from('decisions').select('*').eq('org_id', orgId).returns<DecisionRow[]>();
  if (error) throw error;

  const { data: agents, error: agentsError } = await db.from('agents').select('id, slug, name, ghost').eq('org_id', orgId);
  if (agentsError) throw agentsError;

  const plan = planSync({ orgId, files, existing: existing ?? [], agents: agents ?? [], commit, now: new Date() });

  await applySync(db, plan);

  for (const w of plan.writeBacks) {
    if (!opts.writeBack) continue;
    const path = join(opts.record, DECISIONS_DIR, `${w.recordId}.yaml`);
    const yaml = readFileSync(path, 'utf8');
    writeFileSync(path, writeAnswer(yaml, w.recordId, w.answer));
    const historyFile = join(opts.record, HISTORY_PATH);
    const csv = existsSync(historyFile) ? readFileSync(historyFile, 'utf8') : null;
    writeFileSync(historyFile, appendHistoryRow(csv, historyRow(readDecision(w.recordId, yaml), w.answer)));
    await markWrittenBack(db, [w.rowId]);
  }

  console.log(
    [
      `${opts.org}: ${plan.upserts.length} in the record, ${plan.close.length} closed`,
      plan.writeBacks.length
        ? opts.writeBack
          ? `${plan.writeBacks.length} app answers written into ${opts.record} (not committed): ${plan.writeBacks.map((w) => w.recordId).join(', ')}`
          : `${plan.writeBacks.length} app answers waiting to be written back (run with --write-back): ${plan.writeBacks.map((w) => w.recordId).join(', ')}`
        : null,
      ...plan.invalid.map((i) => `skipped ${i.id}: ${i.error}`),
      ...plan.conflicts.map((c) => `conflict on ${c.recordId}: app said ${c.app}, record says ${c.record}; kept the record's`),
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

async function addOrg(opts: { slug: string; name: string }) {
  const db = admin();
  const { data, error } = await db.from('organizations').upsert({ slug: opts.slug, name: opts.name }, { onConflict: 'slug' }).select('id').single();
  if (error) throw error;
  // Not made through create_organization, so it has no main agent yet; safe to repeat.
  const { error: mainError } = await db.rpc('ensure_main_agent', { target_org: data.id });
  if (mainError) throw mainError;
  console.log(`organisation ${opts.slug} ready`);
}

function installationId(raw: string): number {
  const installation = Number(raw);
  if (!Number.isInteger(installation) || installation <= 0) throw new Error('--installation is the GitHub App installation id');
  return installation;
}

async function setRecord(opts: { org: string; repo: string; installation: string }) {
  const installation = installationId(opts.installation);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(opts.repo)) throw new Error('--repo is owner/name');
  const { data, error } = await admin()
    .from('organizations')
    .update({ record_host: 'github', record_repo: opts.repo, github_installation: installation, record_sync_error: null })
    .eq('slug', opts.org)
    .select('slug');
  if (error) throw error;
  if (!data?.length) throw new Error(`No organisation «${opts.org}»`);
  console.log(`${opts.org}'s record is ${opts.repo} (installation ${installation}); the engine syncs it on its next tick`);
}

/** The organisation's GitHub App installation, wherever its record lives: what its agents' other repos go through. */
async function setGithub(opts: { org: string; installation: string }) {
  const installation = installationId(opts.installation);
  const { data, error } = await admin().from('organizations').update({ github_installation: installation }).eq('slug', opts.org).select('slug');
  if (error) throw error;
  if (!data?.length) throw new Error(`No organisation «${opts.org}»`);
  console.log(`${opts.org}'s agents reach its repos through installation ${installation}`);
}

async function addAgents(opts: { org: string; from: string; runner?: 'ghostaff'; only?: string[]; writes?: string[]; prs?: string[]; onDemand?: boolean }) {
  const db = admin();
  const orgId = await orgBySlug(db, opts.org);
  const agents = readProjectAgents(opts.from, { runner: opts.runner, only: opts.only, writes: opts.writes, prs: opts.prs, onDemand: opts.onDemand });
  if (agents.length === 0) throw new Error('No agent to import: check --from and --only');
  // Other repos are reached through the organisation's GitHub App installation, wherever its record lives
  // (`set-record` for a record on GitHub, `set-github` otherwise). So is a `ritmo` with a CI rule: its queue is read the same way.
  const withRepos = agents.filter((a) => a.runner === 'ghostaff' && (a.repos.length > 0 || a.ci_repo));
  if (withRepos.length > 0) {
    const { data: org, error } = await db.from('organizations').select('github_installation').eq('id', orgId).single<{ github_installation: number | null }>();
    if (error) throw error;
    if (!org.github_installation) {
      throw new Error(`${withRepos.map((a) => a.slug).join(', ')} use other repos or read a CI queue, which need ${opts.org}'s GitHub installation first (org set-github)`);
    }
  }
  // Upsert by (org, slug): running it again refreshes the job and the text, and keeps the agent's
  // threads, runs and access levels. The partial unique index needs the conflict target spelled out.
  for (const a of agents) {
    const { data: found, error: e1 } = await db
      .from('agents')
      .select('id, runner, task_in_record')
      .eq('org_id', orgId)
      .eq('slug', a.slug)
      .maybeSingle<{ id: string; runner: string; task_in_record: boolean }>();
    if (e1) throw e1;
    // A refresh of every agent never moves one back off our runner: that takes saying so (and its job turned back on).
    if (found?.runner === 'ghostaff' && a.runner !== 'ghostaff') {
      console.log(`kept    ${a.name.padEnd(11)} on our runner (move it back only by hand)`);
      continue;
    }
    // Moving onto our runner, its timetable counts from now: the tick starts it at its next fire time, never a missed one.
    // One already there keeps the timetable its people set (refreshRow).
    const moved = refreshRow(a.runner === 'ghostaff' ? { ...a, last_scheduled_at: new Date().toISOString() } : a, found ?? null, !!opts.onDemand);
    // Its instructions in the record (agentes/<slug>/AGENTS.md) are the master: the yaml's prompt never replaces them.
    const row = found?.task_in_record && 'task' in moved ? (({ task: _yaml, ...rest }) => rest)(moved) : moved;
    const { error } = found
      ? await db.from('agents').update(row).eq('id', found.id)
      : await db.from('agents').insert({
          ...row,
          org_id: orgId,
          member_default: 'read',
          // One that changes workflows reads no connected account until an owner names it (agents_workflows_apart).
          ...(a.runner === 'ghostaff' && a.repos.some((r) => r.workflows) ? { accounts: [] } : {}),
        });
    if (error) throw error;
    const repos =
      a.runner === 'ghostaff' && a.repos.length
        ? `, with ${a.repos.map((r) => `${r.repo}${r.main ? ' (writes, main too)' : r.write ? ' (writes)' : ''}${r.prs ? r.write ? ' (its PRs, with gh)' : ' (reads its PRs, with gh)' : ''}${r.ci ? ` (starts ${Object.keys(r.ci.start ?? {}).join(', ') || 'nothing new'})` : ''}${r.workflows ? ' (changes its workflows)' : ''}`).join(', ')}`
        : '';
    const limits =
      a.runner === 'ghostaff'
        ? `, ${a.timeout_seconds / 60} min, ${a.size}${a.max_runs_per_day ? `, up to ${a.max_runs_per_day} a day` : ''}${a.ci_repo ? `, held by ${a.ci_repo}'s CI past ${a.max_ci_queued} queued` : ''}`
        : '';
    const secrets = a.runner === 'ghostaff' && Object.keys(a.secrets).length ? `, secrets ${Object.values(a.secrets).join(', ')}` : '';
    const where = a.runner === 'ghostaff' ? `our runner, ${a.model}${a.schedule ? '' : ', when written to'}${limits}${repos}${secrets}` : a.job_name;
    console.log(`${found ? 'updated' : 'added  '} ${a.name.padEnd(11)} ${a.department.padEnd(10)} ${where}`);
  }
  // Only names go on the row: each value is stored once per organisation, by hand.
  const names = [...new Set(agents.flatMap((a) => (a.runner === 'ghostaff' ? Object.values(a.secrets) : [])))].sort();
  if (names.length) {
    console.log(`Each run gets only the secrets ${opts.org} has stored; store any not stored yet with:`);
    for (const n of names) console.log(`  pnpm --filter @ghostaff/sync org set-secret --org ${opts.org} --name ${n}`);
  }
}

async function setSecret(opts: { org: string; name: string; label?: string; maker?: string }) {
  if (!isSecretName(opts.name)) throw new Error('--name is lower case, digits and hyphens (elevenlabs, correo-gmail…)');
  const { url } = supabaseTarget();
  const project = vaultProjectFor(url);
  const db = admin();
  const orgId = await orgBySlug(db, opts.org);
  const { data: agents, error } = await db.from('agents').select('name, secrets').eq('org_id', orgId).returns<{ name: string; secrets: AgentSecrets | null }[]>();
  if (error) throw error;
  const users = (agents ?? []).flatMap((a) => Object.entries(a.secrets ?? {}).filter(([, n]) => n === opts.name).map(([env]) => `${a.name} (${env})`));
  const existing = await keyRow(db, orgId, opts.name);
  // The row is checked before the value is asked for: a bad --label or --maker stops here, with nothing stored.
  storedRow({ orgId, name: opts.name, existing, at: new Date().toISOString(), label: opts.label, maker: opts.maker });
  const value = await readSecretValue(opts.name);
  putSecret(gcloud, { project, id: agentSecretName(orgId, opts.name), value, labels: { org_id: orgId, kind: 'agent-secret' } });
  const row = storedRow({ orgId, name: opts.name, existing, at: new Date().toISOString(), label: opts.label, maker: opts.maker });
  const { error: rowError } = await db.from('org_secrets').upsert(row, { onConflict: 'org_id,name' });
  if (rowError) throw new Error(`The value is stored, but not its row in Conexiones › Claves (${rowError.message}): run org register-secrets --org ${opts.org} --name ${opts.name}`);
  console.log(
    `${opts.org}'s secret «${opts.name}» stored in ${project}'s vault; ` +
      (users.length ? `the next run of ${users.join(', ')} gets it` : 'no agent names it yet (org add-agents takes them from each yaml)'),
  );
}

/** What the key's row already says, or null when it has none. */
async function keyRow(db: SupabaseClient, orgId: string, name: string): Promise<ExistingKeyRow | null> {
  const { data, error } = await db.from('org_secrets').select('label, maker, stored_at').eq('org_id', orgId).eq('name', name).maybeSingle<ExistingKeyRow>();
  if (error) throw error;
  return data;
}

/**
 * The rows of secrets the vault already has (docs/plans/ongoing/secrets-from-the-app.md, the backfill): for each
 * name the organisation's agents use, or the one named. Reads when the vault made each one, never a value.
 */
async function registerSecrets(opts: { org: string; name?: string; label?: string; maker?: string }) {
  if ((opts.label || opts.maker) && !opts.name) throw new Error('--label and --maker go with --name');
  if (opts.name && !isSecretName(opts.name)) throw new Error('--name is lower case, digits and hyphens (elevenlabs, correo-gmail…)');
  const { url } = supabaseTarget();
  const project = vaultProjectFor(url);
  const db = admin();
  const orgId = await orgBySlug(db, opts.org);
  const { data: agents, error } = await db.from('agents').select('secrets').eq('org_id', orgId).returns<{ secrets: AgentSecrets | null }[]>();
  if (error) throw error;
  const names = opts.name ? [opts.name] : [...new Set((agents ?? []).flatMap((a) => Object.values(a.secrets ?? {})))].filter(isSecretName).sort();
  if (!names.length) console.log(`No agent of ${opts.org} uses a secret.`);
  for (const name of names) {
    const createdAt = vaultCreatedAt(gcloud, project, agentSecretName(orgId, name));
    if (!createdAt) {
      console.log(`missing  ${name}: not in ${project}'s vault; store it from Conexiones › Claves or with org set-secret`);
      continue;
    }
    const existing = await keyRow(db, orgId, name);
    const row = registeredRow({ orgId, name, existing, createdAt, at: new Date().toISOString(), label: opts.label, maker: opts.maker });
    if (!row) {
      console.log(`listed   ${name}`);
      continue;
    }
    // A listed one is only relabelled; a new one is inserted (an upsert would check the half row first).
    const { error: writeError } = existing
      ? await db.from('org_secrets').update({ label: row.label, maker: row.maker, updated_at: row.updated_at }).eq('org_id', orgId).eq('name', name)
      : await db.from('org_secrets').insert(row);
    if (writeError) throw writeError;
    console.log(`${existing ? 'relabel' : 'added  '}  ${name} as «${row.label}»`);
  }
}

async function addMember(opts: { org: string; email: string; name: string; role: string }) {
  const db = admin();
  const orgId = await orgBySlug(db, opts.org);
  const email = opts.email.trim().toLowerCase();
  // Find or create the login. Creating it confirmed lets the person sign in
  // with the emailed code straight away.
  let userId: string | undefined;
  for (let page = 1; !userId; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id;
    if (data.users.length < 200) break;
  }
  if (!userId) {
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
  }
  const { error } = await db
    .from('memberships')
    .upsert({ org_id: orgId, user_id: userId, display_name: opts.name, role: opts.role }, { onConflict: 'org_id,user_id' });
  if (error) throw error;
  // Someone added by hand skips the welcome screen; a profile they already have is kept.
  const profile = await db.from('profiles').upsert({ user_id: userId, full_name: opts.name }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (profile.error) throw profile.error;
  console.log(`${email} is ${opts.role} of ${opts.org}, signs as ${opts.name}`);
}

async function fillsSpare(opts: { org: string; only: string[]; on: boolean }) {
  const db = admin();
  const orgId = await orgBySlug(db, opts.org);
  const { data, error } = await db
    .from('agents')
    .update({ fills_spare: opts.on })
    .eq('org_id', orgId)
    .in('slug', opts.only)
    .or('runner.eq.ghostaff,is_main.eq.true')
    .select('slug');
  if (error) throw error;
  const done = new Set((data ?? []).map((r: { slug: string }) => r.slug));
  const missed = opts.only.filter((s) => !done.has(s));
  if (missed.length) throw new Error(`Not on our runner in ${opts.org}, or no such agent: ${missed.join(', ')} (changed: ${[...done].join(', ') || 'none'})`);
  console.log(`${[...done].join(', ')} ${opts.on ? 'now take extra runs from spare weekly use' : 'no longer take extra runs'}`);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      org: { type: 'string' },
      record: { type: 'string' },
      'write-back': { type: 'boolean', default: false },
      slug: { type: 'string' },
      name: { type: 'string' },
      email: { type: 'string' },
      role: { type: 'string', default: 'member' },
      repo: { type: 'string' },
      installation: { type: 'string' },
      from: { type: 'string' },
      runner: { type: 'string' },
      only: { type: 'string' },
      writes: { type: 'string' },
      prs: { type: 'string' },
      'on-demand': { type: 'boolean', default: false },
      off: { type: 'boolean', default: false },
      provider: { type: 'string' },
      dir: { type: 'string' },
      label: { type: 'string' },
      maker: { type: 'string' },
    },
  });
  const need = (k: keyof typeof values) => {
    const v = values[k];
    if (typeof v !== 'string' || !v) throw new Error(`--${k} is required`);
    return v;
  };
  switch (command) {
    case 'por-decidir':
      return syncPorDecidir({ org: need('org'), record: need('record'), writeBack: !!values['write-back'] });
    case 'add-org':
      return addOrg({ slug: need('slug'), name: need('name') });
    case 'add-agents': {
      const runner = values.runner;
      if (runner !== undefined && runner !== 'ghostaff') throw new Error('--runner is ghostaff (or left out: each agent runs as its job)');
      const only = values.only?.split(',').map((s) => s.trim()).filter(Boolean);
      const writes = values.writes?.split(',').map((s) => s.trim()).filter(Boolean);
      if (writes?.length && (runner !== 'ghostaff' || !only?.length)) throw new Error('--writes goes with --runner ghostaff and --only');
      const prs = values.prs?.split(',').map((s) => s.trim()).filter(Boolean);
      if (prs?.length && (runner !== 'ghostaff' || !only?.length)) throw new Error('--prs goes with --runner ghostaff and --only');
      return addAgents({ org: need('org'), from: need('from'), runner, only, writes, prs, onDemand: !!values['on-demand'] });
    }
    case 'fills-spare': {
      const only = values.only?.split(',').map((s) => s.trim()).filter(Boolean);
      if (!only?.length) throw new Error('--only names the agents, by slug');
      return fillsSpare({ org: need('org'), only, on: !values.off });
    }
    case 'set-secret':
      return setSecret({ org: need('org'), name: need('name'), label: values.label, maker: values.maker });
    case 'register-secrets':
      return registerSecrets({ org: need('org'), name: values.name, label: values.label, maker: values.maker });
    case 'set-record':
      return setRecord({ org: need('org'), repo: need('repo'), installation: need('installation') });
    case 'set-github':
      return setGithub({ org: need('org'), installation: need('installation') });
    case 'add-member': {
      const role = need('role');
      if (role !== 'owner' && role !== 'member') throw new Error('--role is owner or member');
      return addMember({ org: need('org'), email: need('email'), name: need('name'), role });
    }
    case 'import-health': {
      if (need('provider') !== 'whoop') throw new Error('--provider is whoop (the only band with an import today)');
      const counts = await importHealth(admin(), { org: need('org'), provider: 'whoop', dir: need('dir') });
      console.log(`Imported ${counts.records} records and ${counts.metrics} daily metrics into ${values.org}`);
      return;
    }
    default:
      throw new Error('Commands: por-decidir, add-org, add-member, set-record, add-agents, fills-spare, set-secret, register-secrets, import-health');
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
