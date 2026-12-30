// Starts the engine's HTTP service. Configuration comes from the environment
// (see .env.example); on Cloud Run the service-role key comes from Secret
// Manager and Google credentials from the service's own identity.

import { supabaseTeamStore } from './teamReview';
import { serve } from '@hono/node-server';
import { oauthClientOf, supabaseOwnToolsStore } from './ownTools';
import { type EmulatorDeps, supabaseEmulatorStore, sweepEmulators } from './emulators';
import { runAgentTools } from './runTools';
import { createClient } from '@supabase/supabase-js';
import { asPersonFactory } from './settings';
import { supabaseAnswersStore } from './answers';
import { supabaseHandoffStore } from './handoffs';
import { supabaseOutsideAvisosStore } from './outsideAvisos';
import { forgetOldLeads, supabaseLeadsStore } from './leads';
import { forgetOldReports, tellReports } from './messageReports';
import { supabaseEventWakeStore, supabaseOutsideEventsStore } from './outsideEvents';
import { ownSpaceAsPerson, supabaseHealthIngestStore } from './healthIngest';
import { type HealthReadDeps, healthToolsOf, supabaseHealthReadStore } from './healthTools';
import { healthPanelSource } from './healthPanel';
import { supabaseWorkoutStore } from './healthTraining';
import { GoogleAuth } from 'google-auth-library';
import { supabaseAskStore } from './accountAsks';
import { type AccountDeps, accessTokens, isLocalEngine, NotConfigured, supabaseAccountStore, supabaseRefreshLeases, timedFetch, toolsFor } from './accounts';
import { supabaseActionStore } from './actions';
import { type ChannelDeps, createApp } from './app';
import { costOf, supabaseChatStore, writerFactory } from './chatStore';
import { previewConnectors, supabaseStore } from './connections';
import { runClaudePrint, spawnSetupToken } from './claudeCode';
import { claudeLimits, supabaseLimitsStore } from './claudeLimits';
import { codeReach, mirrorAll } from './codePlanMirror';
import { CONNECTORS } from '@ghostaff/shared';
import { listPlan } from '@ghostaff/shared/services';
import { googleOAuth, googleTools } from './google';
import { guidedToolsFor, supabaseGuidedStore } from './guidedAccounts';
import { supabaseGuidedSecretOrphans, supabaseGuideStore, sweepGuidedSecrets } from './guides';
import { type AccountPurgeDeps, type PurgeDeps, purgeAccounts, purgeClosed, slipsBucket, supabaseAccountPurgeStore, supabasePurgeStore } from './purge';
import { supabaseExportStore } from './export';
import { type ConnectionExitDeps, end as endConnection, endLeftConnections, supabaseConnectionExits } from './connectionExits';
import { supabaseConnectionSecretOrphans, sweepConnectionSecrets } from './connectionSecretOrphans';
import { googleBusinessTools } from './googleBusiness';
import { googleInsightsTools } from './googleInsights';
import { instagramOAuth, instagramTools } from './instagram';
import { tiktokOAuth, tiktokTools } from './tiktok';
import { mcpOAuth } from './mcp';
import { appClient } from './apps';
import { microsoftOAuth, microsoftTools } from './microsoft';
import { type CheckResult, checkAnthropicKey, checkOpenAiKey, checkVertexProject } from './providers';
import { CloudAccountNotReady, type CloudAccountDeps, type CloudIdentity, cloudTokens, ensureCloudAccount, type GoogleAccess, type GoogleCall, mintCloudToken, supabaseCloudAccountStore, removeCloudAccounts } from './cloudAccounts';
import { type AskGoogle, checkGoogle, supabaseGoogleResourceStore } from './googleResources';
import { MemoryVault, readAiSecret, SecretManagerVault, type Vault, type VaultListing } from './vault';
import { supabaseAvatarStore } from './avatars';
import { supabaseLogoStore } from './orgLogos';
import { supabaseFileStore } from './files';
import { digestDue, supabaseGeneralStore } from './generalDigest';
import { actionsWriter, cachedRepoToken, freshRepoToken, queuedRuns, repoTokens, runConclusion } from './githubApp';
import { googleCaller } from './googleCaller';
import { type ForgejoConfig, forgejoAdmin } from './forgejo';
import { lessonOrgs, reviewDue, supabaseLessonStore } from './lessons';
import { localCronSeconds, startLocalCron } from './localCron';
import { provisionRecords } from './recordProvision';
import { recordAgentsOf, supabaseCodeEvidenceStore, supabaseMemoryStore, supabasePlanSourceStore, supabaseRecordFiles, supabaseRecordReader, supabaseRecordStore } from './recordStore';
import { supabaseQuestionStore } from './recordSources';
import { canReach, chatMemory, openDecision, recordRepoOf, removeDecisionFile, type RecordSyncDeps, syncAll, syncOrg } from './recordSync';
import { cloudTasksQueue, ensurePushHooks, inlineQueue, type RecordPushDeps } from './recordPush';
import { decisionBriefs, decisionWithdrawer } from './decisionAsks';
import { supabaseRunWakeStore, supabaseWakeStore, wakeAnswered } from './decisionWakes';
import { proposeFromGeneral, supabaseGeneralPlanStore } from './generalPlan';
import { type AgentPlanDeps } from './planTools';
import { supabasePlanWakeStore, wakeTasked } from './planWakes';
import { supabaseBossWakeStore, wakeBosses } from './bossWakes';
import { markProposalOrigin } from './photo';
import { expireRuns } from './jobs';
import { resumeDue } from './runResume';
import type { ChatDeps } from './chat';
import { retryPausedReplies } from './chat';
import { linkTools } from './links';
import { cloudRunLauncher, supabaseJobStore, supabaseRunnerStore, supabaseSpareStore } from './jobsStore';
import { makerKeyCheck } from './keyCheck';
import { supabaseOrgSecretStore } from './orgSecrets';
import { supabaseTranscriptStore, sweepTranscripts } from './transcripts';
import { drainSoon, pushFromEnv, pushTick, supabaseNoticeOutbox, supabaseOutboxStore } from './notify';
import { startRoutines, supabaseRoutineStore } from './routines';
import { supabaseAutonomyStore } from './autonomy';
import { expireWords, wordsExpireAgents } from './wordsExpire';
import { supabaseMandateStore } from './workProposals';
import { holdQuestions } from './questionsADay';
import { supabaseInterviewStore } from './interview';
import { supabaseWaysInStore } from './waysIn';
import { nudgeInterviews } from './interviewTurns';
import { RECORD_STORE_TOKEN_HOURS, type RunnerDeps, startAnswered, startApproved, startFills, startOnEvents, startScheduled, startWaited } from './runner';
import { supabaseWaitStore } from './waits';
import { bigQueryWarehouse, exportUsageDue, supabaseUsageStore } from './usageExport';
import { signedInUser } from './signedIn';
import { DEFAULT_TRANSCRIBE_MODEL, type GoogleRequest, liveFirst, vertexTranscriber } from './transcribe';
import { supabaseImportStore } from './importNotes';
import { supabaseVoiceNoteStore, transcribeLeftBehind } from './voiceNotes';
import { supabaseRunOutboxStore } from './runOutbox';
import { answerOverdueComments, supabaseEpisodeCommentStore } from './episodeComments';
import { supabaseEpisodeStore } from './episodes';
import { ownImageLinks, supabaseCoverStore } from './covers';
import { OPENAI_IMAGE_MODEL, supabaseImageStore } from './images';
import { imapSenderMail, type MailboxDeps, mailboxTools, supabaseMailboxStore } from './mailboxes';
import { type MyInvestorDeps, myInvestorTools, supabaseMailSourceStore } from './myInvestorTools';
import { yahooFundPrices } from './fundPrices';
import { BANK_CALL_TIMEOUT_MS, type BankDeps, bankTools, supabaseBankStore, warnExpiringBanks } from './banks';
import { EnableBanking } from './enableBanking';
import { FinanceCache } from './finance';
import { type BrokerDeps, supabaseBrokerStore, sweepPendingLogins, TR_CALL_TIMEOUT_MS } from './brokers';
import { nodeSocket, TradeRepublic } from './tradeRepublic';
import { tradeRepublicTools } from './tradeRepublicTools';
import { financeToolsOf } from './tools';
import { realLookupDeps } from './mailServers';
import { log } from './log';
import { runTick } from './tick';
import { selfCall } from './channels/inbox';
import { supabaseChannelStore } from './channels/store';
import { instagramApi } from './channels/instagram';
import { whatsappApi } from './channels/whatsapp';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Set ${name} (see apps/engine/.env.example).`);
  return v;
}

const supabaseUrl = required('SUPABASE_URL');
const admin = createClient(supabaseUrl, required('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});
// The main agent's settings run as a person, never as the service role (settings.ts).
const asPerson = asPersonFactory(supabaseUrl, required('SUPABASE_SERVICE_ROLE_KEY'));

const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
const googleRequest: GoogleRequest = async (url, data, opts) => {
  const client = await auth.getClient();
  const res = await client.request({ url, method: 'POST', data, validateStatus: () => true, timeout: opts?.timeoutMs });
  return { status: res.status, data: res.data };
};

// Each organisation's own Google Cloud account, in the environment's tenants project (cloudAccounts.ts).
const googleCall: GoogleCall = async (method, url, data) => {
  const client = await auth.getClient();
  const res = await client.request({ url, method, data, validateStatus: () => true });
  return { status: res.status, data: res.data };
};
// Usage data to BigQuery each night (usageExport.ts), in this environment's own project, the dataset made by setup-env.sh.
const usageDataset = process.env.USAGE_DATASET;
const usageProject = process.env.GCP_PROJECT;
const usageWarehouse =
  usageDataset && usageProject
    ? bigQueryWarehouse({
        project: usageProject,
        dataset: usageDataset,
        location: 'EU',
        http: async ({ method, url, body, headers }) => {
          const client = await auth.getClient();
          const res = await client.request({ url, method, data: body, headers, validateStatus: () => true });
          return { status: res.status, data: res.data };
        },
      })
    : null;
if (!usageWarehouse) log.warn('engine.config.usage.off', { reason: 'usage data not exported: set USAGE_DATASET and GCP_PROJECT.' });
const tenantsProject = process.env.TENANTS_PROJECT;
const engineAccount = process.env.ENGINE_SERVICE_ACCOUNT;
if (!tenantsProject || !engineAccount) log.warn('engine.config.cloudAccounts.off', { reason: 'Google Cloud accounts off (and Claude on Vertex with them): set TENANTS_PROJECT and ENGINE_SERVICE_ACCOUNT.' });
const cloud: CloudAccountDeps | null =
  tenantsProject && engineAccount ? { store: supabaseCloudAccountStore(admin), call: googleCall, tenantsProject, engineAccount } : null;
const cloudToken = cloud ? cloudTokens(cloud) : async () => null;
const googleResources = supabaseGoogleResourceStore(admin);
/** Google's APIs as an organisation's or an agent's account, with a token of its own; null when nobody has made the account. */
async function askGoogleAs(accounts: CloudAccountDeps, who: CloudIdentity): Promise<AskGoogle | null> {
  const minted = await mintCloudToken(accounts, who);
  if (!minted) return null;
  return async (method, url, body) => {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${minted.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
/** Whether the organisation's account may call Claude on Vertex AI in the project: asked as that account, never as the engine. */
async function checkVertexAs(orgId: string, project: string): Promise<CheckResult> {
  if (!cloud) return { ok: false, reason: 'unavailable', detail: 'Google Cloud accounts are off' };
  await ensureCloudAccount(cloud, { orgId, agentId: null });
  let token: string | null;
  try {
    token = await cloudToken(orgId);
  } catch (e) {
    // Just created: Google takes a moment to let the engine act as it. The app says to wait and retry.
    if (e instanceof CloudAccountNotReady) return { ok: false, reason: 'no_access', detail: 'the organisation’s account is not ready yet' };
    throw e;
  }
  if (!token) return { ok: false, reason: 'unavailable', detail: 'no account' };
  return checkVertexProject(project, async (url, body) => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json().catch(() => null) };
  });
}

let vault: Vault & VaultListing;
if (process.env.VAULT === 'memory') {
  log.warn('engine.config.vault.memory', { reason: 'VAULT=memory: keys are kept in memory and lost on restart. Local work only.' });
  vault = new MemoryVault();
} else {
  vault = new SecretManagerVault(auth, required('GCP_PROJECT'), process.env.SECRETS_LOCATION ?? 'europe-west1');
}

// Google: our OAuth client «Ghostaff Conectores». The ID is public; the secret
// comes from Secret Manager on Cloud Run and from .env locally. Without them
// the engine runs, and connecting Google answers «not configured».
const googleClientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
// Instagram and TikTok: our own apps on each platform. Same rule: IDs public, secrets from Secret Manager or .env.
const instagramAppId = process.env.INSTAGRAM_APP_ID;
const instagramAppSecret = process.env.INSTAGRAM_APP_SECRET;
const tiktokClientKey = process.env.TIKTOK_CLIENT_KEY;
const tiktokClientSecret = process.env.TIKTOK_CLIENT_SECRET;
const publicUrl = process.env.ENGINE_PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 8787}`;
const accounts: AccountDeps = {
  accounts: supabaseAccountStore(admin),
  leases: supabaseRefreshLeases(admin),
  vault,
  providers: {
    // The makers' MCP servers need nothing configured: the engine registers itself with each, or uses our own
    // app from the vault (`app: true`). A server that takes only a client metadata document needs the engine
    // on https, so a local engine leaves it off.
    ...Object.fromEntries(
      CONNECTORS.flatMap((c) =>
        c.kind === 'mcp' && (!('httpsOnly' in c) || publicUrl.startsWith('https://')) ? [[c.id, mcpOAuth(c, { vault, publicUrl })]] : [],
      ),
    ),
    // Every Google card of the catalogue, through our one OAuth client.
    ...(googleClientId && googleClientSecret
      ? Object.fromEntries(
          CONNECTORS.flatMap((c) =>
            c.kind === 'google' ? [[c.id, googleOAuth({ clientId: googleClientId, clientSecret: googleClientSecret }, c)]] : [],
          ),
        )
      : {}),
    // Our Entra app, from the vault (scripts/connector-app.sh): until it is there, the card says «not available yet».
    microsoft: microsoftOAuth(appClient(vault, 'microsoft')),
    ...(instagramAppId && instagramAppSecret ? { instagram: instagramOAuth({ appId: instagramAppId, appSecret: instagramAppSecret }) } : {}),
    ...(tiktokClientKey && tiktokClientSecret ? { tiktok: tiktokOAuth({ clientKey: tiktokClientKey, clientSecret: tiktokClientSecret }) } : {}),
  },
  publicUrl,
  returnOrigins: (process.env.APP_RETURN_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  tools: [...googleTools(), ...googleBusinessTools(), ...googleInsightsTools(), ...microsoftTools(), ...instagramTools(), ...tiktokTools()],
};
for (const [id, vars] of [
  ['google', 'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET'],
  ['instagram', 'INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET'],
  ['tiktok', 'TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET'],
] as const) {
  if (!accounts.providers[id]) log.warn('engine.config.connector.off', { connector: id, reason: `${id} connector off: set ${vars}.` });
}
const tokenFor = accessTokens(accounts);

// The record connector: our GitHub App «Ghostaff Registro» (scripts/github-app-registro.mjs). Its ID is public;
// its key comes from Secret Manager on Cloud Run and from .env locally. Without them nothing syncs.
const githubAppId = process.env.GITHUB_APP_ID;
const githubAppKey = process.env.GITHUB_APP_KEY?.replace(/\\n/g, '\n');
if (!githubAppId || !githubAppKey) log.warn('engine.config.recordConnector.off', { reason: 'record connector off: set GITHUB_APP_ID and GITHUB_APP_KEY.' });
// Our own record store (docs/plans/ongoing/record-store.md): Forgejo on the environment's VPC, set up by
// scripts/setup-record-store.sh. Without it, organisations keep only a record they bring on GitHub.
const forgejoUrl = process.env.FORGEJO_URL?.trim();
const forgejoToken = process.env.FORGEJO_ADMIN_TOKEN?.trim();
const forgejo: ForgejoConfig | null =
  forgejoUrl && forgejoToken ? { url: forgejoUrl, adminToken: forgejoToken, adminUser: process.env.FORGEJO_ADMIN_USER ?? 'ghostaff' } : null;
if (!forgejo) log.warn('engine.config.recordStore.off', { reason: 'record store off: set FORGEJO_URL and FORGEJO_ADMIN_TOKEN.' });
const forgejoAdminClient = forgejo ? forgejoAdmin(forgejo) : null;
const recordStore = supabaseRecordStore(admin);
const recordSync: RecordSyncDeps = {
  store: recordStore,
  tokens: githubAppId && githubAppKey ? repoTokens(async () => ({ appId: githubAppId, privateKey: githubAppKey })) : null,
  forgejo,
  files: supabaseRecordFiles(admin),
};
/** How a member signs an agent's commit in the record («Secretaría (por Ana)»): their name in the organisation. */
async function memberName(orgId: string, userId: string): Promise<string | null> {
  const { data } = await admin.from('memberships').select('display_name').eq('org_id', orgId).eq('user_id', userId).maybeSingle<{ display_name: string }>();
  return data?.display_name ?? null;
}
const caller = googleCaller();
// Push notifications (docs/decisions/decision-notifications.md): straight to APNs and FCM, off until
// configured. A database trigger fills the outbox; the engine drains it after its own writes of agent
// messages, and the tick drains whatever those missed.
const pushTransport = pushFromEnv(process.env);
const outbox = supabaseOutboxStore(admin);
const pushDrain = pushTransport ? drainSoon(outbox, pushTransport) : undefined;
const afterAgentWrite = pushDrain?.poke;
// Ghostaff's own runner (runner.ts, apps/runner): the Cloud Run job `agent-runner` beside the engine, running as
// RUNNER_IDENTITY (scripts/deploy-runner.sh). Without it, an agent on our runner says it cannot start.
const runnerIdentity = process.env.RUNNER_IDENTITY?.trim().toLowerCase();
if (!runnerIdentity) log.warn('engine.config.runner.off', { reason: 'our agent runner off: set RUNNER_IDENTITY.' });
// Temporary machines with an Android emulator for a run (emulators.ts), in a project of their own (scripts/setup-emulators.sh).
const emulatorsProject = process.env.EMULATORS_PROJECT?.trim();
if (!emulatorsProject) log.warn('engine.config.emulators.off', { reason: 'Android emulators off: set EMULATORS_PROJECT.' });
const emulators: EmulatorDeps | undefined = emulatorsProject
  ? { store: supabaseEmulatorStore(admin), call: googleCall, project: emulatorsProject, region: 'europe-west1', zones: ['europe-west1-b', 'europe-west1-c', 'europe-west1-d'] }
  : undefined;
const runner: RunnerDeps | undefined = runnerIdentity
  ? {
      store: supabaseRunnerStore(admin),
      job: {
        project: process.env.GCP_PROJECT ?? 'ghostaff-prod',
        region: process.env.RUNNER_REGION ?? 'europe-west1',
        name: process.env.RUNNER_JOB ?? 'agent-runner',
        identity: runnerIdentity,
      },
      largeJobName: process.env.RUNNER_JOB_LARGE ?? 'agent-runner-large',
      engineUrl: publicUrl,
      vault,
      async record(orgId) {
        const org = await recordSync.store.orgWithRecord(orgId);
        return org && canReach(recordSync, org) ? org : null;
      },
      recordStore:
        forgejo && forgejoAdminClient ? { admin: forgejoAdminClient, adminUser: forgejo.adminUser, agentsOf: (orgId) => recordAgentsOf(admin, orgId) } : null,
      freshToken: freshRepoToken(async () => (githubAppId && githubAppKey ? { appId: githubAppId, privateKey: githubAppKey } : null)),
      ciQueued: queuedRuns(async () => (githubAppId && githubAppKey ? { appId: githubAppId, privateKey: githubAppKey } : null)),
      ciRun: runConclusion(async () => (githubAppId && githubAppKey ? { appId: githubAppId, privateKey: githubAppKey } : null)),
      actions: actionsWriter(async () => (githubAppId && githubAppKey ? { appId: githubAppId, privateKey: githubAppKey } : null)),
      commitEmail: process.env.RECORD_COMMIT_EMAIL ?? 'ghostaff-registro[bot]@users.noreply.github.com',
      transcripts: supabaseTranscriptStore(admin),
      waits: supabaseWaitStore(admin),
      ...(emulators ? { emulators } : {}),
      trialAgents: new Set((process.env.HARNESS_TRIAL_AGENTS ?? '').split(' ').filter(Boolean)),
      webAgents: new Set((process.env.HARNESS_WEB_AGENTS ?? '').split(' ').filter(Boolean)),
      trialRuns: new Set((process.env.HARNESS_TRIAL_RUNS ?? '').split(' ').filter(Boolean)),
      // A run gets its own token as the organisation's account, never the chat's cached one.
      ...(cloud ? { cloudToken: (who: CloudIdentity) => mintCloudToken(cloud, who), googleResources } : {}),
    }
  : undefined;
const handoffStore = supabaseHandoffStore(admin, afterAgentWrite);
const runOutbox = supabaseRunOutboxStore(admin, { afterAgentWrite });
// The programmes agents publish (episodes.ts, escuchar.md): from a run's outbox and from the chat's tool.
const episodes = supabaseEpisodeStore(admin, { afterAgentWrite });
const episodeComments = supabaseEpisodeCommentStore(admin);
// Programmes' covers (covers.ts): set by their agent, and an agent's own image on a decision's card.
const covers = supabaseCoverStore(admin);
// The organisation's mailboxes (mailboxes.ts): a laptop's engine may also reach a local test server.
const local = isLocalEngine(publicUrl);
const mailboxes: MailboxDeps = {
  store: supabaseMailboxStore(admin),
  vault,
  net: { allowPrivate: local, trustAnyCert: local },
  lookup: realLookupDeps(),
  files: runOutbox,
};
// The organisation's banks (banks.ts, personal-finance.md): Enable Banking as our app there, from the vault
// (`engine-app-banco`: the application id and its PEM key); until it is there, the card says «not available yet».
const enableBankingApp = appClient(vault, 'banco');
// The bank and broker secrets whose row went, or never came (connectionSecretOrphans.ts): queued, then swept by the tick.
const connectionExits = supabaseConnectionExits(admin);
const connectionSecretOrphans = supabaseConnectionSecretOrphans(admin);
const banks: BankDeps = {
  store: supabaseBankStore(admin),
  attempts: accounts.accounts,
  vault,
  async client() {
    const app = await enableBankingApp();
    if (!app.clientSecret) throw new NotConfigured('banco');
    return new EnableBanking({ appId: app.clientId, privateKey: app.clientSecret }, timedFetch(fetch, BANK_CALL_TIMEOUT_MS));
  },
  publicUrl,
  returnOrigins: accounts.returnOrigins,
  cache: new FinanceCache(),
  secrets: connectionSecretOrphans,
};
// MyInvestor (myInvestorTools.ts): read from its operation mails in one of the organisation's mailboxes, its funds
// valued at today's price from Yahoo Finance (fundPrices.ts).
const myInvestor: MyInvestorDeps = {
  store: supabaseMailSourceStore(admin),
  mailboxes: mailboxes.store,
  mail: imapSenderMail(mailboxes),
  prices: yahooFundPrices(),
  cache: new FinanceCache(),
};
const notices = supabaseNoticeOutbox(admin);
// Trade Republic (brokers.ts, tradeRepublicTools.ts): its web app's private API, signed in with the person's phone
// and PIN, kept in the vault; each call to it gives up after a while (its socket reads have their own limit).
const brokers: BrokerDeps = {
  store: supabaseBrokerStore(admin),
  vault,
  tr: new TradeRepublic(timedFetch(fetch, TR_CALL_TIMEOUT_MS), nodeSocket),
  notices,
  cache: new FinanceCache(),
  secrets: connectionSecretOrphans,
};
// Personal finance's read-only tools: each provider's, merged into the one seam the chat, actions and runs read
// (financeToolsFor), asked only when the organisation's preview list has it (tools.ts, financeToolsOf).
const financeToolsFor = financeToolsOf(
  (orgId) => previewConnectors(admin, orgId),
  [
    ['banco', (orgId) => bankTools(banks, orgId)],
    ['myinvestor', (orgId) => myInvestorTools(myInvestor, orgId)],
    ['traderepublic', (orgId) => tradeRepublicTools(brokers, orgId)],
  ],
);
// The space's kept health history (healthTools.ts, wearables.md Readers): read-only tools for every agent of a personal
// space with nobody but its person in it (health.agents_may_read), in the chat, a draft's trial and runs.
const healthIngestStore = supabaseHealthIngestStore(admin);
const healthRead: Required<HealthReadDeps> = { store: supabaseHealthReadStore(admin), workouts: supabaseWorkoutStore(admin, healthIngestStore) };
const healthToolsFor = (orgId: string) => healthToolsOf(healthRead, orgId);
const jobs = {
  runner,
  jobs: supabaseJobStore(admin, { afterAgentWrite }),
  outbox: runOutbox,
  episodes,
  launch: cloudRunLauncher(auth),
  async syncOrg(orgId: string) {
    const org = await recordSync.store.orgWithRecord(orgId);
    if (org && canReach(recordSync, org)) {
      const r = await syncOrg(recordSync, org);
      log.info('engine.record.sync.org.finished', { orgId: r.org, ok: r.ok, summary: r.summary });
    }
  },
};
// An agent's own accesses to an app with an API, given through a guide (guidedAccounts.ts).
const guided = supabaseGuidedStore(admin);
const guidedTools = (orgId: string, agentId: string) => guidedToolsFor(guided, vault, orgId, agentId);
// The guides that give them (guides.ts): started from a reply, driven by the app through the engine.
const guideStore = supabaseGuideStore(admin);
// The credentials of guides and accesses deleted with their agent, conversation or organisation, for the tick to remove.
const guidedSecretOrphans = supabaseGuidedSecretOrphans(admin);
const chatStore = supabaseChatStore(admin, { afterAgentWrite });
// What the people said in General, summarised by day (generalDigest.ts).
const generalStore = supabaseGeneralStore(admin, (threadId, q) => chatStore.searchMessages(threadId, q));
// Files sent in the chat (files.ts): the agent sees the photos it is asked about.
const fileStore = supabaseFileStore(admin);
// Companies' logos (orgLogos.ts): from the app, or from a photo in a chat once an owner approves.
const logoStore = supabaseLogoStore(admin);
// Dirección's interview of each space (interview.ts, direccion-goes-after-you.md).
const interviewStore = supabaseInterviewStore(admin);
// The plan (planTools.ts, roadmap.md PR 3): every agent reads it, and proposes to it and moves its own tasks in the record.
const planDeps: AgentPlanDeps = { store: recordSync.store, read: (orgId) => listPlan(admin, orgId) };
const mandateStore = supabaseMandateStore(admin);
const chatDeps: ChatDeps = {
  logos: logoStore,
  interviews: interviewStore,
  waysIn: supabaseWaysInStore(admin),
  fileOf: (path) => fileStore.get(path),
  chat: chatStore,
  afterPersonWrite: pushDrain?.poke,
  writerFor: writerFactory(vault, cloudToken),
  costOf,
  toolsFor: (orgId) => toolsFor(accounts, tokenFor, orgId),
  asPerson,
  orgReader: admin,
  team: supabaseTeamStore(admin),
  jobs,
  asks: supabaseAskStore(admin),
  guidedToolsFor: guidedTools,
  mailToolsFor: (orgId, place) => mailboxTools(mailboxes, orgId, place),
  financeToolsFor,
  healthToolsFor,
  healthPanel: healthPanelSource(healthRead),
  guides: guideStore,
  decisions: {
    open: (a) => openDecision(recordSync, a),
    briefs: (ids) => decisionBriefs(admin, ids),
    withdraw: decisionWithdrawer(admin, (a) => removeDecisionFile(recordSync, a)),
  },
  // The organisation's memory in the record (memory.ts, business-brain.md): read by every chat agent, written by the
  // main agent, on whichever host keeps the record (Órdago's stays on GitHub until its flip, ordago-record-flip.md).
  memory: chatMemory(recordSync, supabaseMemoryStore(admin), memberName),
  recordReader: supabaseRecordReader(admin),
  questions: supabaseQuestionStore(admin),
  // Each agent's photo (photo.ts, agent-photo.md): written into the record and projected at once, as the sync does.
  photos: {
    setPhoto: (p) => recordSync.store.setPhoto(p),
    setPhotoDay: (d) => recordSync.store.setPhotoDay(d),
    setSettings: (agentId, settings, sha) => recordSync.store.setPhotoSettings(agentId, settings, sha),
    memberName,
    proposalFrom: (agentId, messageId) => markProposalOrigin(admin, agentId, messageId),
  },
  // Each agent's trays (trays.ts, sede-and-trays.md): written into the record and projected at once, as the sync does.
  trays: { store: recordSync.store, memberName },
  // Each agent's collections (collections.ts), the same way.
  collections: { store: recordSync.store, memberName },
  episodes,
  covers,
  // Generated images (images.ts, agent-images.md): Google's model as the organisation, or its own OpenAI key.
  images: {
    store: supabaseImageStore(
      admin,
      async (orgId) => {
        const [account] = await chatStore.aiAccounts(orgId, OPENAI_IMAGE_MODEL);
        return account && account.provider === 'openai' ? readAiSecret(vault, orgId, account) : null;
      },
      { afterAgentWrite },
    ),
    cloudToken,
  },
  links: linkTools(),
  autonomy: supabaseAutonomyStore(admin),
  mandates: mandateStore,
  general: generalStore,
  plan: planDeps,
};
// Voice notes' transcripts: Gemini on Vertex AI in the EU, billed to Ghostaff's own project (transcribe.ts).
const gcpProject = process.env.GCP_PROJECT;
if (!gcpProject) log.warn('engine.config.voiceNotes.off', { reason: 'voice notes off: set GCP_PROJECT.' });
const transcriber = gcpProject
  ? liveFirst(vertexTranscriber({ project: gcpProject, model: process.env.TRANSCRIBE_MODEL || DEFAULT_TRANSCRIBE_MODEL, request: googleRequest }))
  : undefined;
// Every push to a record seen at once (recordPush.ts): the host calls /records/push/<host> signed with this
// environment's secret, and a Cloud Tasks queue runs the sync in a request of its own. Without the secret, the
// tick alone syncs; without the queue (a local engine), the push's own request does.
const recordWebhookSecret = process.env.RECORD_WEBHOOK_SECRET?.trim() || null;
const recordSyncQueue = process.env.RECORD_SYNC_QUEUE?.trim();
if (!recordWebhookSecret) log.warn('engine.config.recordPush.off', { reason: 'pushes to records are seen by the tick only: set RECORD_WEBHOOK_SECRET.' });
const syncOne = async (org: Parameters<typeof syncOrg>[1]) => {
  const r = await syncOrg(recordSync, org);
  log.info('engine.record.sync.push.finished', { orgId: r.org, ok: r.ok, summary: r.summary });
  return r.ok;
};
/** The agents of an organisation whose decisions' answers are in its record now go on: the tick's two steps, for it alone. */
const wakeOne = async (orgId: string) => {
  // Side by side: starting a run takes seconds, and a turn in a chat may take minutes.
  const done = await Promise.allSettled([wakeAnswered(chatDeps, wakeStore, orgId), startAnswered(chatDeps, jobs, runWakeStore, orgId)]);
  const failed = done.find((d) => d.status === 'rejected');
  if (failed) throw failed.reason;
};
const recordPush: RecordPushDeps = {
  secret: recordWebhookSecret,
  store: recordStore,
  reaches: (org) => canReach(recordSync, org),
  queue:
    recordSyncQueue && engineAccount
      ? cloudTasksQueue({ queue: recordSyncQueue, publicUrl, serviceAccount: engineAccount }, googleRequest)
      : inlineQueue(async (orgId) => {
          const org = await recordSync.store.orgWithRecord(orgId);
          if (!org || !canReach(recordSync, org) || !(await syncOne(org))) return;
          // Not waited for: this may be the host's own request, and a wake is a whole turn of the agent.
          void wakeOne(orgId).catch((e: unknown) => log.error('engine.record.sync.wake.failed', { orgId, error: e }));
        }),
  sync: syncOne,
  wake: wakeOne,
  callers: { fromToken: caller, audience: publicUrl, allowed: engineAccount ? [engineAccount.toLowerCase()] : [] },
};
const githubRecordToken = githubAppId && githubAppKey ? freshRepoToken(async () => ({ appId: githubAppId, privateKey: githubAppKey })) : null;
const planSourceStore = supabasePlanSourceStore(admin);
const codeEvidenceStore = supabaseCodeEvidenceStore(admin);
// Built once, so the code repos' `evidence` tokens are cached across ticks; and what the evidence said once of a
// source (its roads not set, or one refused) is said once per engine process (codePlanMirror.ts).
const planSourceReach = codeReach(recordSync, githubRecordToken && cachedRepoToken(githubRecordToken, 'evidence'));
const planEvidenceSaid = new Set<string>();
const voiceStore = supabaseVoiceNoteStore(admin);
const routineStore = supabaseRoutineStore(admin);
const wakeStore = supabaseWakeStore(admin);
const bossWakeStore = supabaseBossWakeStore(admin);
const planWakeStore = supabasePlanWakeStore(admin);
const runWakeStore = supabaseRunWakeStore(admin);
const eventWakeStore = supabaseEventWakeStore(admin, afterAgentWrite);
const spareStore = supabaseSpareStore(admin);
const usageStore = supabaseUsageStore(admin);
const connectionEnds: ConnectionExitDeps = { exits: connectionExits, connections: { store: supabaseStore(admin), vault }, accounts, mailboxes, banks, brokers, myInvestor };
// The deletion for good of what was closed 30 days ago (purge.ts). Off without the bucket that keeps its slips outside
// the database: those organisations then stay closed, and nothing is deleted. A founder turns it on (scripts/env.sh).
const closingsBucket = process.env.CLOSINGS_BUCKET?.trim();
// And off without all it must reach: a record or an account left behind with no row leading to it is never found again.
const slips = closingsBucket
  ? slipsBucket({
      bucket: closingsBucket,
      http: async ({ method, url, body, headers }) => {
        const client = await auth.getClient();
        const res = await client.request({ url, method, data: body, headers, validateStatus: () => true });
        return { status: res.status };
      },
    })
  : null;
const purge: PurgeDeps | null = slips && forgejoAdminClient && cloud
  ? {
      store: supabasePurgeStore(admin),
      keepSlip: slips.organisation,
      vault,
      disconnect: (c) => endConnection(connectionEnds, c),
      removeRecord: (orgId) => forgejoAdminClient.removeRecord(orgId),
      removeCloudAccounts: (orgId) => removeCloudAccounts(cloud, orgId),
      async forgetUsage(orgId) {
        if (usageWarehouse) return usageWarehouse.forget(orgId);
        if (await usageStore.lastExported()) throw new Error('its usage was exported, and this engine can’t reach it');
      },
    }
  : null;
// With the organisations': on or off together.
const accountPurge: AccountPurgeDeps | null = purge && slips ? { store: supabaseAccountPurgeStore(admin), keepSlip: slips.account } : null;
if (!purge) log.warn('engine.config.purge.off', { reason: 'closed organisations and accounts are not deleted: set CLOSINGS_BUCKET, the record store and TENANTS_PROJECT.' });

const cronCallers = (process.env.CRON_CALLERS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

// The minute tick (Cloud Scheduler → POST /cron): records, syncs, runs, routines, paused replies, digests, pushes.
const cron = {
  callerFromToken: caller,
  audience: publicUrl,
  callers: cronCallers,
  // Each step is caught on its own (tick.ts): one failing is logged and the rest still run.
  tick: () =>
    runTick({
      records: {
        run: async () => {
          if (!forgejo || !forgejoAdminClient) return 0;
          const made = await provisionRecords({ store: recordSync.store, admin: forgejoAdminClient, adminUser: forgejo.adminUser, agentsOf: (orgId) => recordAgentsOf(admin, orgId) });
          for (const m of made) log.info('engine.tick.records.provision.succeeded', { summary: m });
          return made.length;
        },
        fallback: 0,
      },
      // Every record has its push hook to this engine, those just made included.
      pushHooks: {
        run: async () => {
          if (!recordWebhookSecret) return 0;
          const notes = await ensurePushHooks({ store: recordSync.store, secret: recordWebhookSecret, publicUrl, forgejo: forgejoAdminClient, githubToken: githubRecordToken });
          for (const n of notes) log.info('engine.tick.pushHooks.org.finished', { summary: n });
          return notes.length;
        },
        fallback: 0,
      },
      synced: {
        run: async () => {
          const synced = await syncAll(recordSync);
          for (const s of synced) log.info('engine.tick.sync.org.finished', { orgId: s.org, ok: s.ok, summary: s.summary });
          return synced.map((s) => ({ org: s.org, ok: s.ok }));
        },
        fallback: [] as { org: string; ok: boolean }[],
      },
      runTokensSwept: {
        run: async () => {
          if (!forgejoAdminClient) return false;
          const before = new Date(Date.now() - RECORD_STORE_TOKEN_HOURS * 3_600_000);
          for (const user of await forgejoAdminClient.agentUsers()) await forgejoAdminClient.sweepRunTokens(user, before);
          return true;
        },
        fallback: false,
      },
      expired: { run: () => expireRuns(chatDeps, jobs), fallback: 0 },
      // After the runs that died are closed: a hand-off whose run ended or stopped polling expires (handoffs.ts).
      handoffs: { run: () => handoffStore.expire(), fallback: 0 },
      // After the runs that died are closed: their emulators, and any other machine nobody uses (emulators.ts).
      emulatorsSwept: { run: async () => (emulators ? sweepEmulators(emulators) : 0), fallback: 0 },
      transcriptsSwept: { run: () => sweepTranscripts(runner), fallback: 0 },
      // The chats and runs of the agents whose words are kept 90 days (wordsExpire.ts); off without WORDS_EXPIRE_AGENTS.
      wordsExpired: { run: async () => expireWords(admin, wordsExpireAgents(process.env.WORDS_EXPIRE_AGENTS)), fallback: 0 },
      guidedSecretsSwept: { run: () => sweepGuidedSecrets(guidedSecretOrphans, vault), fallback: 0 },
      // Before the timetable: a paused run holds its agent, and carries on before anything new starts.
      resumed: { run: () => resumeDue(chatDeps, jobs), fallback: 0 },
      // Replies paused because every AI account was at its limit (chat.ts).
      repliesRetried: { run: () => retryPausedReplies(chatDeps), fallback: 0 },
      // Comments on episodes whose tagged agents still owe an answer (episodeComments.ts).
      episodeComments: { run: () => answerOverdueComments(chatDeps, episodeComments), fallback: 0 },
      started: { run: () => startScheduled(chatDeps, jobs), fallback: 0 },
      // After the timetables, so a fire takes its agent first: extra runs from spare weekly use (spareCredit.ts).
      filled: { run: () => startFills(chatDeps, jobs, spareStore), fallback: 0 },
      // Routines (agent-routines.md).
      routines: { run: () => startRoutines(chatDeps, jobs, routineStore), fallback: 0 },
      // Dirección's interview: offers nobody answered, and the morning question nobody answered (interviewTurns.ts).
      interviews: { run: () => nudgeInterviews(chatDeps, interviewStore), fallback: 0 },
      // After the sync wrote this tick's answers into the record: the agents that asked them go on (decisionWakes.ts).
      // Most already did, after the sync queued when the person answered (recordPush.ts).
      decisionsWoken: { run: () => wakeAnswered(chatDeps, wakeStore), fallback: 0 },
      // A task given to an agent: one turn in its chat to take it up (planWakes.ts, roadmap.md PR 3).
      tasksWoken: { run: () => wakeTasked(chatDeps, planWakeStore), fallback: 0 },
      // What a helper needs reaches its boss first, in the helper's chat (bossWakes.ts, agents-under-agents.md).
      bossesWoken: { run: () => wakeBosses(chatDeps, bossWakeStore), fallback: 0 },
      // The same for agents on our runner that opened theirs in the record: a run with the answers (agent-wake-ups.md).
      answerRuns: { run: () => startAnswered(chatDeps, jobs, runWakeStore), fallback: 0 },
      // Work the weekly review proposed for an agent and a person approved (workProposals.ts).
      approvedWork: { run: () => startApproved(chatDeps, jobs, mandateStore), fallback: 0 },
      // Agents on our runner whose own wait is due (`esperar`, waits.ts): a run with the note they left.
      wakeRuns: { run: () => startWaited(chatDeps, jobs), fallback: 0 },
      // What systems outside sent an agent (POST /events): a run with it, or people told when none could look (outsideEvents.ts).
      eventRuns: { run: () => startOnEvents(chatDeps, jobs, eventWakeStore), fallback: 0 },
      // Voice notes the app never asked to transcribe; before the day's summary, which reads their words (voiceNotes.ts).
      voiceNotes: { run: () => transcribeLeftBehind({ chat: chatDeps, voice: voiceStore, transcriber }), fallback: 0 },
      // Yesterday's General, summarised for the agents once the day is over (general-chat.md).
      digests: { run: () => digestDue({ chat: chatStore, writerFor: chatDeps.writerFor, costOf, general: generalStore }), fallback: 0 },
      // Then what people agreed in those days, as Dirección's proposals for the plan (generalPlan.ts).
      generalPlan: {
        run: () =>
          proposeFromGeneral({
            chat: chatStore,
            writerFor: chatDeps.writerFor,
            costOf,
            general: generalStore,
            store: supabaseGeneralPlanStore(admin),
            plan: planDeps,
            repoFor: (orgId) => recordRepoOf(recordSync, orgId),
          }),
        fallback: 0,
      },
      // The code repos' plans, as tasks of the organisation's plan, and what their code says of each (codePlanMirror.ts).
      codePlans: { run: () => mirrorAll(planDeps, planSourceStore, codeEvidenceStore, planSourceReach, planEvidenceSaid), fallback: 0 },
      // A bank's consent that ends within a week: whoever connected it is told once, by day; one over turns failing (banks.ts).
      bankConsents: { run: () => warnExpiringBanks({ store: banks.store, notices }, new Date()), fallback: null },
      // Trade Republic logins nobody confirmed in ten minutes, and their secret half in the vault (brokers.ts).
      loginsSwept: { run: () => sweepPendingLogins(brokers), fallback: 0 },
      // The accounts of whoever left an organisation (connectionExits.ts), before the sweep of what they leave in the vault.
      connectionsLeft: { run: () => endLeftConnections(connectionEnds), fallback: 0 },
      // Bank and broker secrets whose row went (an organisation deleted whole) or never came (connectionSecretOrphans.ts).
      connectionSecretsSwept: { run: () => sweepConnectionSecrets(connectionSecretOrphans, vault), fallback: 0 },
      // What people corrected in their answers, as lessons their agents keep (lessons.ts); off without LESSON_REVIEWS.
      lessons: {
        run: () => reviewDue({ store: supabaseLessonStore(admin), chat: chatStore, writerFor: chatDeps.writerFor, costOf, memory: chatDeps.memory }, lessonOrgs(process.env.LESSON_REVIEWS)),
        fallback: 0,
      },
      // ghostaff.ai's leads, 180 days after they came (leads.ts).
      leadsForgotten: { run: () => forgetOldLeads(admin), fallback: 0 },
      // The agents' messages people reported (messageReports.ts): the founders hear of the new ones, before the pushes; the old ones go.
      reportsTold: { run: () => tellReports(admin, process.env.REPORTS_ORG?.trim() ?? ''), fallback: 0 },
      reportsForgotten: { run: () => forgetOldReports(admin), fallback: 0 },
      // Before the pushes: what fits in each person's questions of the day, and the rest held (questionsADay.ts).
      questionsHeld: { run: () => holdQuestions(admin), fallback: 0 },
      // After the runs and routines, so what they just posted goes out in this tick.
      pushes: { run: () => pushTick(outbox, pushTransport), fallback: null },
      // The days that ended, to BigQuery for Ghostaff's own Producto (usage-data.md).
      usage: { run: async () => (usageWarehouse ? (await exportUsageDue({ store: usageStore, warehouse: usageWarehouse })).length : 0), fallback: 0 },
      // After everything people wait for, and after the usage of the days it lived: organisations closed 30 days ago, for good (purge.ts).
      closedPurged: { run: async () => (purge ? purgeClosed(purge) : 0), fallback: 0 },
      // Then accounts deleted 30 days ago.
      accountsPurged: { run: async () => (accountPurge ? purgeAccounts(accountPurge) : 0), fallback: 0 },
    }),
};

// Ghostaff's WhatsApp number and Instagram account (whatsapp-instagram-channels.md): each on when the Meta
// app's secret, its token and its webhook's verify token are in this project's Secret Manager and its ids
// are in scripts/env.sh. On Cloud Run a batch's answer is a request of the engine to itself, as itself.
/** The variables trimmed, or null (with a warning naming the missing ones) when any is unset. */
function channelEnv<K extends string>(channel: 'whatsapp' | 'instagram', names: readonly K[]): Record<K, string> | null {
  const values = Object.fromEntries(names.map((n) => [n, process.env[n]?.trim() ?? ''])) as Record<K, string>;
  const missing = names.filter((n) => !values[n]);
  if (!missing.length) return values;
  log.warn(`engine.config.${channel}.off`, { reason: `Ghostaff's ${channel} off: set ${missing.join(', ')}.` });
  return null;
}
const whatsappEnv = channelEnv('whatsapp', ['META_APP_SECRET', 'WHATSAPP_TOKEN', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_NUMBER'] as const);
const instagramEnv = channelEnv('instagram', ['META_APP_SECRET', 'INSTAGRAM_CHANNEL_TOKEN', 'INSTAGRAM_VERIFY_TOKEN', 'INSTAGRAM_ACCOUNT_ID', 'INSTAGRAM_USERNAME'] as const);
let channels: ChannelDeps | undefined;
if (whatsappEnv || instagramEnv) {
  const selfIdentity = engineAccount && publicUrl.startsWith('https://');
  if (!selfIdentity) log.warn('engine.config.channels.inProcess', { reason: 'Channel replies run in this process (no ENGINE_SERVICE_ACCOUNT or no https URL). Local work only.' });
  channels = {
    ...(whatsappEnv
      ? {
          whatsapp: {
            appSecret: whatsappEnv.META_APP_SECRET,
            verifyToken: whatsappEnv.WHATSAPP_VERIFY_TOKEN,
            phoneNumberId: whatsappEnv.WHATSAPP_PHONE_NUMBER_ID,
            number: whatsappEnv.WHATSAPP_NUMBER,
            api: whatsappApi({ token: whatsappEnv.WHATSAPP_TOKEN, phoneNumberId: whatsappEnv.WHATSAPP_PHONE_NUMBER_ID }),
          },
        }
      : {}),
    ...(instagramEnv
      ? {
          instagram: {
            appSecret: instagramEnv.META_APP_SECRET,
            verifyToken: instagramEnv.INSTAGRAM_VERIFY_TOKEN,
            accountId: instagramEnv.INSTAGRAM_ACCOUNT_ID,
            username: instagramEnv.INSTAGRAM_USERNAME.replace(/^@/, ''),
            api: instagramApi({ token: instagramEnv.INSTAGRAM_CHANNEL_TOKEN, accountId: instagramEnv.INSTAGRAM_ACCOUNT_ID }),
          },
        }
      : {}),
    store: supabaseChannelStore(admin),
    ...(selfIdentity
      ? {
          kick: selfCall({ url: publicUrl, idToken: async () => (await auth.getIdTokenClient(publicUrl)).idTokenProvider.fetchIdToken(publicUrl) }),
          self: { callerFromToken: caller, audience: publicUrl, account: engineAccount },
        }
      : {}),
  };
}

// ghostaff.ai's «Cuéntanos tu empresa» goes to this organisation's Dirección (leads.ts): Ghostaff, on beta.
const leadsOrg = process.env.LEADS_ORG?.trim();
if (!leadsOrg) log.warn('engine.config.leads.off', { reason: 'POST /leads off: set LEADS_ORG to the slug of the organisation that hears of them.' });

const app = createApp({
  store: supabaseStore(admin),
  ...(leadsOrg ? { leads: { store: supabaseLeadsStore(admin, leadsOrg, afterAgentWrite) } } : {}),
  answers: { store: supabaseAnswersStore(admin) },
  exports: {
    store: supabaseExportStore(admin),
    recordFor: (orgId) => recordRepoOf(recordSync, orgId),
    async recordBundle(orgId) {
      const org = await recordStore.orgWithRecord(orgId);
      return org?.host === 'ghostaff' && forgejoAdminClient ? forgejoAdminClient.bundle(org.repo) : null;
    },
  },
  outsideEvents: { store: supabaseOutsideEventsStore(admin, supabaseAnswersStore(admin)) },
  handoffs: {
    store: handoffStore,
    // Both are needed for the live view: the anon key is public (the channel's apikey), the JWT secret signs the relay token.
    relay: process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_JWT_SECRET ? { url: supabaseUrl, anonKey: process.env.SUPABASE_ANON_KEY, jwtSecret: process.env.SUPABASE_JWT_SECRET } : null,
  },
  outsideAvisos: { store: supabaseOutsideAvisosStore(admin, supabaseAnswersStore(admin), afterAgentWrite) },
  vault,
  checks: {
    anthropic: (key) => checkAnthropicKey(key),
    openai: (key) => checkOpenAiKey(key),
    vertex: checkVertexAs,
  },
  async userFromToken(token) {
    return (await signedInUser(admin.auth, token))?.id ?? null;
  },
  ...(cloud ? { cloudAccount: (who: CloudIdentity) => ensureCloudAccount(cloud, who) } : {}),
  ...(cloud ? { checkGoogle: (orgId: string) => checkGoogle({ store: googleResources, as: (who) => askGoogleAs(cloud, who) }, orgId) } : {}),
  async agentGoogleAccess(orgId, agentId) {
    const { data, error } = await admin.from('agents').select('google_access').eq('org_id', orgId).eq('id', agentId).maybeSingle<{ google_access: GoogleAccess }>();
    if (error) throw error;
    return data?.google_access ?? null;
  },
  chat: chatDeps,
  episodeComments,
  reports: { callerFromToken: caller, audience: publicUrl },
  ownTools: {
    store: supabaseOwnToolsStore(admin),
    async callerFromToken(token) {
      const clientId = oauthClientOf(token);
      if (!clientId) return null;
      const user = await signedInUser(admin.auth, token);
      return user ? { userId: user.id, clientId } : null;
    },
    toolsOf: (orgId) => runAgentTools(chatDeps, { orgId, accounts: null }),
    publicUrl: publicUrl.replace(/\/$/, ''),
    authServer: `${supabaseUrl}/auth/v1`,
  },
  claudeSignIn: { spawn: spawnSetupToken },
  claudeLimits: claudeLimits({ store: supabaseLimitsStore(admin), vault, run: runClaudePrint }),
  voice: voiceStore,
  imports: supabaseImportStore(admin),
  files: fileStore,
  cardMedia: { asPerson, cloud, ownImage: ownImageLinks(covers) },
  avatars: supabaseAvatarStore(admin),
  logos: logoStore,
  photoRecord: (orgId) => recordRepoOf(recordSync, orgId),
  plan: { ...planDeps, repoFor: (orgId) => recordRepoOf(recordSync, orgId) },
  transcriber,
  pushes: pushDrain,
  accounts,
  actions: {
    actions: supabaseActionStore(admin),
    toolsFor: (orgId) => toolsFor(accounts, tokenFor, orgId),
    guidedToolsFor: guidedTools,
    mailToolsFor: (orgId) => mailboxTools(mailboxes, orgId),
    financeToolsFor,
    asPerson,
    logos: logoStore,
  },
  mailboxes,
  banks,
  myInvestor,
  brokers,
  healthIngest: { store: healthIngestStore, isOwnSpace: ownSpaceAsPerson(asPerson) },
  guides: { chat: chatDeps, store: guideStore, accesses: guided, vault },
  orgSecrets: supabaseOrgSecretStore(admin),
  keyCheck: makerKeyCheck(),
  cron,
  ...(channels ? { channels } : {}),
  recordPush,
});

const port = Number(process.env.PORT ?? 8787);
const server = serve({ fetch: app.fetch, port }, () => log.info('engine.server.listen.succeeded', { port }));
app.injectWebSocket(server);

// Locally nothing calls /cron (it needs Cloud Scheduler's identity): with the in-memory vault and
// LOCAL_CRON_SECONDS the engine ticks itself (localCron.ts). Never in production.
const localTick = localCronSeconds(process.env);
if (localTick) {
  log.warn('engine.localCron.start.succeeded', { seconds: localTick, reason: `local cron: ticking every ${localTick}s (LOCAL_CRON_SECONDS).` });
  startLocalCron(() => cron.tick(), localTick);
}
