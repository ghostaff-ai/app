// The engine's HTTP service: it connects AI accounts and outside accounts, and
// it is the agents' always-on service for the team chat (an agent answering in
// a thread). Every call but /health, /ready and a provider's sign-in callback carries
// the person's Supabase access token, so the engine knows who is asking; what
// they may do is checked against their membership. The callback only passes the
// provider's code on to the app, which finishes the connect signed in (accounts.ts).

import { createNodeWebSocket } from '@hono/node-ws';
import { type Context, Hono } from 'hono';
import type { CloudIdentity, GoogleAccess } from './cloudAccounts';
import type { GoogleCheck } from './googleResources';
import { log } from './log';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { type ClaudeSession, type ClaudeSessionDeps, claudeSession, MAX_MESSAGE } from './claudeSession';
import { type AccountDeps, disconnectAccount, finishAccountConnect, returnFromProvider, startAccountConnect } from './accounts';
import { connectMailbox, disconnectMailbox, lookupMailServer, type MailboxDeps } from './mailboxes';
import { connectMailSource, disconnectMailSource, type MyInvestorDeps } from './myInvestorTools';
import { type BankDeps, disconnectBank, finishBankConnect, listBanks, startBankConnect } from './banks';
import { type BrokerDeps, confirmLogin, connectLogin, disconnectLogin, reloginLogin } from './brokers';
import { type ActionDeps, approveAction, rejectAction, undoAction } from './actions';
import { type AnswersDeps, readAnswers } from './answers';
import { OUTSIDE_EVENTS_PER_HOUR, type OutsideEventsDeps, queueOutsideEvent } from './outsideEvents';
import { fireOutsideAviso, MAX_AVISO_BODY, OUTSIDE_AVISOS_PER_HOUR, type OutsideAvisosDeps } from './outsideAvisos';
import { APP_ERROR_SENDS_PER_HOUR, logAppErrors, MAX_APP_ERRORS_BODY } from './appErrors';
import { handleLead, LEADS_OVERALL, LEADS_PER_SENDER, type LeadsDeps, MAX_LEAD_BODY } from './leads';
import { CONNECTORS, isBlockKind, type Limits, PLAN_LIMITS } from '@ghostaff/shared';
import { readWidgetChange, type WidgetChange } from '@ghostaff/shared/record';
import { answerEpisodeComment, type EpisodeCommentStore } from './episodeComments';
import { agentHello, answerWaiting, type ChatDeps, replyInThread, resumeInThread } from './chat';
import { offerInterview } from './interviewTurns';
import { approveGuide, checkGuide, type GuideDeps, getGuide, guidedAccessUndo, guideStep, MAX_STEP_BODY, pendingGuides, rejectGuide, removeGuidedAccess } from './guides';
import { PHOTO_TOO_BIG } from './guideModel';
import { mayStart, reportRun } from './jobs';
import { runCheckDecisions, runGoogleToken, runRepoToken, runRecordToken, runSpec } from './runner';
import { readRunFile } from './runFiles';
import { renewEmulator, runEmulator } from './emulators';
import { closeHandoff, type HandoffDeps, openHandoff, pollHandoff } from './handoffs';
import { callRunTool, listRunTools, MAX_TOOL_CALL_BYTES } from './runTools';
import { MAX_TRANSCRIPT_BYTES, pastRuns, pastTranscript, runTranscript } from './transcripts';
import { MAX_RESUME_STATE_BYTES, readResumeState, receiveResumeState } from './runResume';
import { clientMetadataDocument } from './mcp';
import { connectAi, type Deps, disconnectAi, Refusal, requireMember, requireOwner } from './connections';
import { type HealthIngestDeps, ingestHealth, MAX_INGEST_BYTES } from './healthIngest';
import { COMPANY_STORE, type MemoryPlace } from './memory';
import { editMemory, MemoryEditRefusal, memoryHistory, memoryVersion } from './memoryEdits';
import { handleOwnTools, oauthClientOf, OWN_TOOLS_PATH, type OwnToolsDeps, resourceMetadata } from './ownTools';
import { bearer, type CallerFromToken } from './googleCaller';
import { startDraft } from './agentDrafts';
import { trialDraft } from './agentTrial';
import type { PushDrain } from './notify';
import { NoteLimiter, type Transcriber } from './transcribe';
import { type AvatarStore, removeAvatar, setAvatar } from './avatars';
import { type LogoStore, removeLogo, setLogo } from './orgLogos';
import { answerPhotoProposal, changeWidgets, movePhotoBlock, ProposalRefusal } from './photo';
import {
  answerProposals,
  createMilestone,
  createTask,
  deleteTask,
  importTrello,
  parseMilestonePatch,
  parseNewMilestone,
  parseNewTask,
  parseProposalAnswer,
  parseTaskPatch,
  type PersonAuthor,
  type PlanDeps,
  planRecordId,
  PlanRefusal,
  updateMilestone,
  updateTask,
} from './plan';
import type { RecordRepo } from './recordSync';
import { answerGiven, MAX_PUSH_BODY, PUSH_HOSTS, type PushHost, type RecordPushDeps, receivePush, syncPushed } from './recordPush';
import { type FileStore, type IncomingFile, isUuid, sameSender, sendFile, sendFileToAgent } from './files';
import { shareWithAgent } from './shares';
import { answerBatch, type ChannelApi, type ChannelStore, type Inbound, receive, type ReplyRequest } from './channels/inbox';
import { parseInstagramWebhook } from './channels/instagram';
import { signedByMeta, verifyChallenge } from './channels/meta';
import { parseWebhook } from './channels/whatsapp';
import { stream } from 'hono/streaming';
import { linkPreview } from './linkPreview';
import { type CardMediaDeps, cardMediaLinks } from './cardMedia';
import { dictate } from './dictation';
import { oggToM4a } from './audioConvert';
import { IMPORTED_NOTES_PER_HOUR, type ImportStore, importVoiceNote, MAX_NOTE_BODY } from './importNotes';
import { deleteMessage, type IncomingNote, sendVoiceNote, sendVoiceNoteToThread, transcribeVoiceNote, type VoiceNoteStore } from './voiceNotes';
import { type ExportDeps, exportZip, openExport, webStream } from './export';
import { receiveOutboxFile } from './runOutbox';
import type { KeyCheck } from './keyCheck';
import { approveSecret, type OrgSecretStore, rejectSecret, removeSecret, replaceSecret, storeSecret } from './orgSecrets';

/** Calls from Google service accounts, not people: the scheduler's tick (ordago-agents-in-ghostaff.md). */
export interface CronDeps {
  callerFromToken: CallerFromToken;
  /** The audience the ID tokens are issued for: the engine's public URL. */
  audience: string;
  /** The service accounts allowed to tick. */
  callers: string[];
  /** One tick: sync every record, start what is due. Answers with what it did. */
  tick(): Promise<unknown>;
}

export interface AppDeps extends Deps {
  /** The signed-in person behind a Supabase access token, or null. */
  /** Whose token it is; null when it is refused. Throws when that can't be told now (signedIn.ts). */
  userFromToken(token: string): Promise<string | null>;
  /**
   * The organisation's own Google Cloud account, created the first time
   * (cloudAccounts.ts): what a customer grants roles to. Off without a tenants project.
   */
  cloudAccount?(who: CloudIdentity): Promise<string>;
  /** Which Google Cloud account this agent of this organisation gets; null when it is not one of its agents. */
  agentGoogleAccess?(orgId: string, agentId: string): Promise<GoogleAccess | null>;
  /** Asks Google what the organisation's agents can really reach (googleResources.ts). Off without a tenants project. */
  checkGoogle?(orgId: string): Promise<GoogleCheck>;
  /** The team chat: agents answering in threads. */
  chat: ChatDeps;
  /** The comments on episodes that tag agents (episodeComments.ts). */
  episodeComments?: EpisodeCommentStore;
  /** A person's own tools reaching their organisations' accounts at /mcp (ownTools.ts); off without it. */
  ownTools?: OwnToolsDeps;
  /** Outside accounts connected by signing in there. */
  accounts: AccountDeps;
  /** What agents propose to do with those accounts, for an owner to approve. */
  actions: ActionDeps;
  /** The scheduler's tick; off when not configured. */
  cron?: CronDeps;
  /** Checks the Google ID token of a job reporting its run (jobs.ts); off when not configured. */
  reports?: { callerFromToken: CallerFromToken; audience: string };
  /** A Claude subscription's limits, read with a tiny call when nobody knows them (claudeLimits.ts). */
  claudeLimits?(orgId: string, connectionId: string): Promise<Limits | null>;
  /** Connecting a Claude subscription through Claude Code's own sign-in (claudeSession.ts). */
  claudeSignIn?: Omit<ClaudeSessionDeps, 'store' | 'vault' | 'userFromToken' | 'now'>;
  /** Voice notes: the bucket and the person's messages (voiceNotes.ts). */
  voice?: VoiceNoteStore;
  /** Voice notes of an imported chat (importNotes.ts); off when not configured. */
  imports?: ImportStore;
  /** Their audio as one every phone plays (audioConvert.ts); injectable for tests. */
  toM4a?: (ogg: Uint8Array) => Promise<Uint8Array>;
  importLimiter?: NoteLimiter;
  /** Files sent in the chat: the bucket and the person's messages (files.ts). */
  files?: FileStore;
  /** Profile photos (avatars.ts). */
  avatars?: AvatarStore;
  /** Companies' logos (orgLogos.ts). */
  logos?: LogoStore;
  /** The organisation's record, our record store or GitHub, where an answer to a photo's proposal goes (photo.ts). */
  photoRecord?: (orgId: string) => Promise<RecordRepo | null>;
  /** The organisation's plan (plan.ts): its store, and its record wherever it is; off when not configured. */
  plan?: PlanDeps & { repoFor(orgId: string): Promise<RecordRepo | null> };
  filesLimiter?: NoteLimiter;
  /** The videos and pictures on a card, signed from the organisation's own bucket (cardMedia.ts); off when not configured. */
  cardMedia?: CardMediaDeps;
  /** A voice note into text (transcribe.ts); off when not configured, and voice notes with it. */
  transcriber?: Transcriber;
  /** Voice notes' per-person limit (30 an hour by default); injectable for tests. */
  transcribeLimiter?: NoteLimiter;
  /** People's answers for a system outside Ghostaff, read with an owner's read key (answers.ts). */
  answers?: AnswersDeps;
  /** Everything an organisation has, for its owners to take away (export.ts). */
  exports?: ExportDeps;
  /** A run asking a person to take over its browser (handoffs.ts); off when not configured. */
  handoffs?: HandoffDeps;
  /** Agents' avisos fired by a system outside Ghostaff, with an owner's key (outsideAvisos.ts). */
  outsideAvisos?: OutsideAvisosDeps;
  /** What happened in a system outside, for an agent's run to look at (outsideEvents.ts). */
  outsideEvents?: OutsideEventsDeps;
  /** ghostaff.ai's «Cuéntanos tu empresa», for the organisation LEADS_ORG names (leads.ts); off when not configured. */
  leads?: LeadsDeps;
  /** Guides an agent starts to get an access (guides.ts); off when not configured. */
  guides?: GuideDeps;
  /** The drain of pushes that a request's writes queued (notify.ts); off when push is. */
  pushes?: PushDrain;
  /** The organisation's keys' rows (orgSecrets.ts); off when not configured. */
  orgSecrets?: OrgSecretStore;
  /** Tries a new key with its maker before it is stored (keyCheck.ts); none: stored unchecked. */
  keyCheck?: KeyCheck;
  /** Ghostaff's WhatsApp number and Instagram account (channels/); off when neither is configured. */
  channels?: ChannelDeps;
  /** A push to a record syncing its organisation at once (recordPush.ts); off when not configured. */
  recordPush?: RecordPushDeps;
  /** Mailboxes connected with an address and a password (mailboxes.ts); off when not configured. */
  mailboxes?: MailboxDeps;
  /** Banks read over PSD2 through Enable Banking (banks.ts); off when not configured. */
  banks?: BankDeps;
  /** MyInvestor read from its operation mails in a connected mailbox (myInvestorTools.ts); off when not configured. */
  myInvestor?: MyInvestorDeps;
  /** Brokers signed in with the person's login, Trade Republic (brokers.ts); off when not configured. */
  brokers?: BrokerDeps;
  /** A band's records sent by its person's bridge app (healthIngest.ts); off when not configured. */
  healthIngest?: HealthIngestDeps;
}

/** What both of Ghostaff's Meta channels have: the webhook's keys and the calls back. */
interface MetaChannel {
  /** The Meta app's secret: it signs every webhook. */
  appSecret: string;
  /** What Meta sends back when the webhook is set up. */
  verifyToken: string;
  api: ChannelApi;
}

/** Ghostaff's own WhatsApp number and Instagram account (whatsapp-instagram-channels.md); each off when not configured. */
export interface ChannelDeps {
  whatsapp?: MetaChannel & {
    /** The number's id in Meta, and the number itself for the app's link. */
    phoneNumberId: string;
    number: string;
  };
  instagram?: MetaChannel & {
    /** The account's Instagram id, and its username for the app's link. */
    accountId: string;
    username: string;
  };
  store: ChannelStore;
  /**
   * Starts a batch's answer in a request of its own (inbox.ts, selfCall); absent, it runs in this
   * process, which only a laptop can afford (Cloud Run takes the CPU once the webhook has answered).
   */
  kick?: (req: ReplyRequest) => Promise<void>;
  /** The engine's own service account: the only caller of POST /internal/channel-reply. */
  self?: { callerFromToken: CallerFromToken; audience: string; account: string };
  /** How long a batch waits for more before the agent answers (5 s). */
  quietMs?: number;
}

/** A webhook's body: Meta's are a few KB. */
const MAX_WEBHOOK_BYTES = 1024 * 1024;

type Env = { Variables: { userId: string; accessToken: string } };

/** The matched route's pattern (`/orgs/:orgId/secrets`), never the path itself: a path can carry ids and codes. */
const routeOf = (c: Context<Env>): string => {
  try {
    return c.req.routePath;
  } catch {
    return 'unmatched';
  }
};
const orgOf = (c: Context<Env>): string | undefined => {
  try {
    return c.req.param('orgId') || undefined;
  } catch {
    return undefined;
  }
};

/** The engine's routes; `injectWebSocket` hooks the WebSocket route into the Node server. */
export function createApp(deps: AppDeps) {
  // The person behind an app session. A token Supabase issued to an outside client (a person's own tool) reaches
  // only /mcp (ownTools.ts): the rest of the engine is the app's.
  const appUser = async (token: string) => (oauthClientOf(token) ? null : deps.userFromToken(token));
  const app = new Hono<Env>();
  const { upgradeWebSocket, injectWebSocket, wss } = createNodeWebSocket({ app });
  // The only socket is the Claude sign-in, whose messages are tiny: ws would
  // otherwise buffer up to 100 MiB from anyone, signed in or not.
  (wss.options as { maxPayload?: number }).maxPayload = MAX_MESSAGE;

  // Bearer tokens, no cookies: any origin may call, the token is the guard. Browsers keep the permission two hours
  // (the most Chrome allows), or they would ask again before each repeated call.
  app.use('*', cors({ origin: '*', allowMethods: ['GET', 'POST', 'PATCH', 'DELETE'], allowHeaders: ['Authorization', 'Content-Type', 'X-File-Name', 'X-Caption'], maxAge: 7200 }));

  // A request that wrote an agent's message, or a person's in General, answers once its pushes are out: after the answer, Cloud Run
  // gives the instance no CPU, and they would wait for the tick. Requests that wrote none do not wait.
  const pushes = deps.pushes;
  if (pushes) app.use('*', (_c, next) => pushes.request(next));

  // Voice notes (voiceNotes.ts) and files (files.ts), from the app or from WhatsApp: one limit per person for both.
  const voice = { chat: deps.chat, voice: deps.voice, transcriber: deps.transcriber, limiter: deps.transcribeLimiter ?? new NoteLimiter(), files: deps.files };
  const importDeps = {
    ...voice,
    store: deps.store,
    imports: deps.imports,
    toM4a: deps.toM4a ?? oggToM4a,
    limiter: deps.importLimiter ?? new NoteLimiter({ max: IMPORTED_NOTES_PER_HOUR }),
  };
  const fileDeps = { chat: deps.chat, files: deps.files, limiter: deps.filesLimiter ?? new NoteLimiter({ max: 60 }) };

  app.get('/health', (c) => c.json({ ok: true }));

  // Readiness, for a deploy to check a new revision before it gets traffic (scripts/deploy-engine.sh): one read
  // from the database and one from the vault, each with the engine's own credentials. Names what failed, never why.
  app.get('/ready', async (c) => {
    const nobody = '00000000-0000-0000-0000-000000000000';
    const within = (p: Promise<unknown>) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), 5_000)));
      return Promise.race([p, late]).finally(() => clearTimeout(timer));
    };
    const checks: Record<string, () => Promise<unknown>> = { database: () => deps.store.membership(nobody, nobody), vault: () => deps.vault.get('engine-ready-probe') };
    const results = await Promise.all(
      Object.entries(checks).map(([name, check]) => within(Promise.resolve().then(check)).then(() => null, () => name)),
    );
    const failed = results.filter((name) => name !== null);
    return failed.length ? c.json({ ok: false, failed }, 503) : c.json({ ok: true });
  });

  // Who Ghostaff is, for MCP servers that take a URL as the client id (CIMD). Public by design.
  app.get('/oauth/client-metadata.json', (c) => c.json(clientMetadataDocument(deps.accounts.publicUrl, CONNECTORS)));

  // The provider sends the browser here after sign-in; no Supabase token on this one.
  app.get('/connections/oauth/:provider/callback', async (c) => {
    const to = await returnFromProvider(deps.accounts, c.req.param('provider'), {
      state: c.req.query('state'),
      code: c.req.query('code'),
      error: c.req.query('error'),
    });
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    if (!to) return c.text('Este enlace ya no sirve. Vuelve a Ghostaff y conecta la cuenta otra vez.', 400);
    return c.redirect(to, 302);
  });

  // Cloud Scheduler, as its own service account; no Supabase token on this one.
  app.post('/cron', async (c) => {
    const cron = deps.cron;
    const token = bearer(c.req.header('Authorization'));
    const caller = cron && token ? await cron.callerFromToken(token, cron.audience) : null;
    if (!cron || !caller || !cron.callers.includes(caller)) return c.json({ error: 'unauthorized' }, 401);
    return c.json({ ok: true, did: await cron.tick() });
  });

  // A record's host on each push, signed with the environment's webhook secret (recordPush.ts); no Supabase token on
  // this one. Answers at once: the sync goes on the queue.
  app.post('/records/push/:host', bodyLimit({ maxSize: MAX_PUSH_BODY, onError: (c) => c.json({ error: 'too_big' }, 413) }), async (c) => {
    const host = c.req.param('host') as PushHost;
    if (!deps.recordPush || !PUSH_HOSTS.includes(host)) return c.json({ error: 'not found' }, 404);
    const a = await receivePush(deps.recordPush, host, (name) => c.req.header(name), await c.req.text());
    return c.json(a.body, a.status);
  });

  // The queue's call for one pushed organisation, as the engine's own service account (recordPush.ts).
  app.post('/records/sync', async (c) => {
    const push = deps.recordPush;
    const token = bearer(c.req.header('Authorization'));
    const caller = push && token ? await push.callers.fromToken(token, push.callers.audience) : null;
    if (!push || !caller || !push.callers.allowed.includes(caller)) return c.json({ error: 'unauthorized' }, 401);
    const a = await syncPushed(push, await c.req.json().catch(() => null));
    return c.json(a.body, a.status);
  });

  // An agent's job at the end of a run, as its own service account (jobs.ts); no Supabase token on this one.
  app.post('/runs/report', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    const done = await reportRun(deps.chat, deps.chat.jobs, caller, body);
    // Someone wrote while the job worked: what waits gets its answer now, each with its author's rights.
    if (done.threadId) {
      const thread = await deps.chat.chat.thread(done.threadId);
      if (thread) await answerWaiting(deps.chat, thread).catch(() => {});
    }
    return c.json({ ok: true, run: done.run });
  });

  // A legacy job asking, before it starts, whether Ghostaff knows it, as its own service account (jobs.ts mayStart).
  app.post('/runs/may-start', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs) return c.json({ error: 'unauthorized' }, 401);
    return c.json({ ok: true, ...(await mayStart(deps.chat.jobs, caller, await c.req.json().catch(() => null))) });
  });

  // Our runner fetching its run's spec, once, and a fresh record token later, as its own service account and with
  // the run's nonce (runner.ts); no Supabase token on these. What they answer is secret: never cached.
  app.post('/runs/:id/spec', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await runSpec(deps.chat, deps.chat.jobs, caller, c.req.param('id'), body));
  });

  app.post('/runs/:id/record-token', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await runRecordToken(deps.chat.jobs, caller, c.req.param('id'), body));
  });

  // One file of the conversation that started the run (runFiles.ts), for our runner to leave in ~/adjuntos/.
  app.post('/runs/:id/files', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    const bytes = await readRunFile(deps.chat, deps.chat.jobs, caller, c.req.param('id'), body);
    return c.body(new Uint8Array(bytes), 200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
  });

  // Our runner asking, before its run ends, what is wrong with the decisions its agent wrote (runner.ts).
  app.post('/runs/:id/check-decisions', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    return c.json(await runCheckDecisions(deps.chat.jobs, caller, c.req.param('id'), body));
  });

  app.post('/runs/:id/repo-token', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await runRepoToken(deps.chat.jobs, caller, c.req.param('id'), body));
  });

  // One file the run left in its outbox (runOutbox.ts), before it reports: the raw file, its name in the query, the nonce in a header.
  app.post('/runs/:id/outbox', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const stored = await receiveOutboxFile(deps.chat, deps.chat.jobs, caller, c.req.param('id'), {
      nonce: c.req.header('X-Run-Nonce'),
      name: c.req.query('name'),
      contentType: c.req.header('Content-Type'),
      contentLength: c.req.header('Content-Length'),
      body: c.req.raw.body,
    });
    return c.json(stored, 201);
  });

  app.post('/runs/:id/google-token', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await runGoogleToken(deps.chat.jobs, caller, c.req.param('id'), body));
  });

  // A temporary machine with an Android emulator for this run (emulators.ts), and the run saying it is still there.
  app.post('/runs/:id/emulator', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await runEmulator(deps.chat.jobs, caller, c.req.param('id'), body));
  });

  app.post('/runs/:id/emulator/renew', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    return c.json(await renewEmulator(deps.chat.jobs, caller, c.req.param('id'), body));
  });

  // The connected accounts' tools of a run (runTools.ts): the list and one call, as our runner's account with the
  // run's nonce; the runner serves them to Claude Code on 127.0.0.1. What they answer is the organisation's: never cached.
  app.post('/runs/:id/tools', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await listRunTools(deps.chat, deps.chat.jobs, caller, c.req.param('id'), body));
  });

  app.post('/runs/:id/tools/call', bodyLimit({ maxSize: MAX_TOOL_CALL_BYTES, onError: (c) => c.json({ error: 'too_big' }, 413) }), async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await callRunTool(deps.chat, deps.chat.jobs, caller, c.req.param('id'), body));
  });

  // A run asking its person to take over its browser tab, polling while they have it, and closing (handoffs.ts): as our
  // runner's account with the run's nonce. The relay token is secret: never cached.
  const handoffRoute = async (c: Context, call: (hand: HandoffDeps, caller: string, body: unknown) => Promise<unknown>) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner || !deps.handoffs) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await call(deps.handoffs, caller, body));
  };
  app.post('/runs/:id/handoffs', (c) => handoffRoute(c, (h, caller, body) => openHandoff(deps.chat, deps.chat.jobs!, h, caller, c.req.param('id'), body)));
  app.post('/runs/:id/handoffs/:handoff', (c) => handoffRoute(c, (h, caller, body) => pollHandoff(deps.chat, deps.chat.jobs!, h, caller, c.req.param('id'), c.req.param('handoff'), body)));
  app.post('/runs/:id/handoffs/:handoff/close', (c) => handoffRoute(c, (h, caller, body) => closeHandoff(deps.chat, deps.chat.jobs!, h, caller, c.req.param('id'), c.req.param('handoff'), body)));

  // A run's own transcript, gzipped, before it reports; and an agent reading earlier runs of its organisation through
  // its run (transcripts.ts). As our runner's account, with the run's nonce: in a header for the transcript, whose body
  // is the gzip itself. What they answer is the organisation's: never cached.
  app.post(
    '/runs/:id/transcript',
    bodyLimit({ maxSize: MAX_TRANSCRIPT_BYTES, onError: (c) => c.json({ error: 'too_big' }, 413) }),
    async (c) => {
      const reports = deps.reports;
      const token = bearer(c.req.header('Authorization'));
      const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
      if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
      const gz = new Uint8Array(await c.req.arrayBuffer());
      return c.json(await runTranscript(deps.chat.jobs, caller, c.req.param('id'), c.req.header('X-Ghostaff-Nonce'), gz));
    },
  );

  // What a run had when it reached its subscription's limit, before it reports, and the execution that carries
  // on reading it back (runResume.ts). As our runner's account, with the run's nonce. Never cached.
  app.post(
    '/runs/:id/resume-state',
    bodyLimit({ maxSize: MAX_RESUME_STATE_BYTES, onError: (c) => c.json({ error: 'too_big' }, 413) }),
    async (c) => {
      const reports = deps.reports;
      const token = bearer(c.req.header('Authorization'));
      const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
      if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
      const gz = new Uint8Array(await c.req.arrayBuffer());
      return c.json(await receiveResumeState(deps.chat.jobs, caller, c.req.param('id'), c.req.header('X-Ghostaff-Nonce'), gz));
    },
  );

  app.post('/runs/:id/resume-state/read', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    const gz = await readResumeState(deps.chat.jobs, caller, c.req.param('id'), (body as { nonce?: unknown } | null)?.nonce);
    return c.body(gz as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store' });
  });

  app.post('/runs/:id/past-runs', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await pastRuns(deps.chat.jobs, caller, c.req.param('id'), body));
  });

  app.post('/runs/:id/past-runs/:other', async (c) => {
    const reports = deps.reports;
    const token = bearer(c.req.header('Authorization'));
    const caller = reports && token ? await reports.callerFromToken(token, reports.audience) : null;
    if (!reports || !caller || !deps.chat.jobs?.runner) return c.json({ error: 'unauthorized' }, 401);
    const body = await c.req.json().catch(() => null);
    const gz = await pastTranscript(deps.chat.jobs, caller, c.req.param('id'), c.req.param('other'), body);
    return c.body(gz as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store' });
  });

  // Connecting a Claude subscription: one WebSocket for the whole sign-in. A
  // browser cannot set headers on a WebSocket, so the Supabase token comes as
  // the first message instead (claudeSession.ts checks it).
  app.get(
    '/connections/ai/claude/session',
    upgradeWebSocket(() => {
      let session: ClaudeSession | null = null;
      return {
        onOpen(_event, ws) {
          const socket = { send: (m: Record<string, unknown>) => ws.send(JSON.stringify(m)), close: () => ws.close() };
          if (!deps.claudeSignIn) {
            socket.send({ type: 'error', code: 'claude_unavailable' });
            socket.close();
            return;
          }
          session = claudeSession(
            { ...deps.claudeSignIn, store: deps.store, vault: deps.vault, userFromToken: appUser, now: deps.now },
            socket,
          );
        },
        onMessage(event) {
          if (typeof event.data === 'string') session?.onMessage(event.data);
        },
        onClose() {
          session?.onClose();
        },
      };
    }),
  );

  // Ghostaff's WhatsApp number and Instagram account (channels/, whatsapp-instagram-channels.md): Meta
  // calls these, signed with the app's secret, never with a person's token.
  const channels = deps.channels;
  const inbox = channels && {
    files: fileDeps,
    voice,
    store: channels.store,
    api: (ch: 'whatsapp' | 'instagram') => channels[ch]?.api ?? null,
    strangers: new NoteLimiter({ max: 1 }),
    codes: new NoteLimiter({ max: 5 }),
  };
  const runBatch = async (req: ReplyRequest) => {
    await answerBatch({ files: fileDeps, voice }, req, channels?.quietMs === undefined ? {} : { quietMs: channels.quietMs });
    await pushes?.settle();
  };
  const metaWebhook = <K extends 'whatsapp' | 'instagram'>(channel: K, parse: (body: unknown, meta: NonNullable<ChannelDeps[K]>) => Inbound[]) => {
    const meta = channels?.[channel] as ChannelDeps[K] | undefined;
    app.get(`/webhooks/${channel}`, (c) => {
      if (!meta) return c.json({ error: 'not_found' }, 404);
      const challenge = verifyChallenge((name) => c.req.query(name), meta.verifyToken);
      return challenge ? c.text(challenge) : c.json({ error: 'forbidden' }, 403);
    });
    app.post(`/webhooks/${channel}`, bodyLimit({ maxSize: MAX_WEBHOOK_BYTES, onError: (c) => c.json({ error: 'too_big' }, 413) }), async (c) => {
      if (!channels || !inbox || !meta) return c.json({ error: 'not_found' }, 404);
      const raw = new Uint8Array(await c.req.arrayBuffer());
      if (!signedByMeta(meta.appSecret, raw, c.req.header('X-Hub-Signature-256'))) return c.json({ error: 'unauthorized' }, 401);
      let body: unknown;
      try {
        body = JSON.parse(new TextDecoder().decode(raw));
      } catch {
        return c.json({ error: 'bad_request' }, 400);
      }
      const replies: ReplyRequest[] = [];
      let failed = false;
      for (const inbound of parse(body, meta)) {
        try {
          const reply = await receive(inbox, inbound);
          if (reply) replies.push(reply);
        } catch (e) {
          // Meta sends it all again: what was stored is seen and skipped, the rest is handled then.
          log.error('engine.channels.receive.failed', { channel, error: e });
          failed = true;
          break;
        }
      }
      // What was stored is answered now: Meta's retry skips it.
      for (const reply of replies) {
        if (!channels.kick) {
          void runBatch(reply).catch((e) => log.error('engine.channels.reply.failed', { error: e }));
          continue;
        }
        await channels.kick(reply).catch((e) => log.error('engine.channels.reply.kick.failed', { error: e }));
      }
      return failed ? c.json({ error: 'unavailable' }, 503) : c.json({ ok: true });
    });
  };
  metaWebhook('whatsapp', (body, number) => parseWebhook(body, number.phoneNumberId));
  metaWebhook('instagram', (body, account) => parseInstagramWebhook(body, account.accountId));
  // A batch's answer (channels/inbox.ts): its headers at once, so the webhook can answer Meta, and the
  // request open until the agent has written and its pushes are out, so Cloud Run keeps the CPU for it.
  app.post('/internal/channel-reply', async (c) => {
    const self = channels?.self;
    const token = bearer(c.req.header('Authorization'));
    const caller = self && token ? await self.callerFromToken(token, self.audience) : null;
    if (!self || !caller || caller !== self.account.toLowerCase()) return c.json({ error: 'unauthorized' }, 401);
    const body = (await c.req.json().catch(() => null)) as Partial<ReplyRequest> | null;
    const ids = [body?.userId, body?.threadId, body?.messageId];
    if (!ids.every((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))) return c.json({ error: 'bad_request' }, 400);
    const req = body as ReplyRequest;
    return stream(c, async (out) => {
      await out.write('\n');
      // A line every 30 s: the caller's fetch drops a body silent for 5 minutes, and with it the request.
      const beat = setInterval(() => void out.write('\n').catch(() => {}), 30_000);
      try {
        await runBatch(req);
        await out.write('ok\n');
      } catch (e) {
        log.error('engine.channels.reply.failed', { error: e });
        await out.write('failed\n');
      } finally {
        clearInterval(beat);
      }
    });
  });

  // Everything an organisation has, in one ZIP (export.ts): the link an owner asked for (create_export_link), opened in
  // any browser, so it carries its own token and no session.
  app.get('/exports/:token', async (c) => {
    if (!deps.exports) return c.json({ error: 'not_found' }, 404);
    // Whoever only asks what is there (a mail scanner, a preview) doesn't take the link's one download.
    if (c.req.method === 'HEAD') return c.body(null, 200, { 'Content-Type': 'application/zip', 'Cache-Control': 'no-store' });
    const exports = deps.exports;
    const link = await openExport(exports, c.req.param('token'));
    const release = () => void exports.store.release(link.linkId).catch((e: unknown) => log.error('engine.export.release.failed', { error: e }));
    try {
      const { filename, body } = await exportZip(exports, link.orgId);
      body.once('close', release);
      return c.body(webStream(body), 200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex',
      });
    } catch (e) {
      release();
      throw e;
    }
  });

  // People's answers, for a customer's own system with a read key, not a person's token (answers.ts).
  const answerReads = deps.answers ? { ...deps.answers, limiter: deps.answers.limiter ?? new NoteLimiter({ max: 600 }) } : null;
  app.get('/answers', async (c) => {
    if (!answerReads) return c.json({ error: 'not_found' }, 404);
    return c.json(await readAnswers(answerReads, c.req.header('Authorization'), c.req.query()));
  });

  // An agent's aviso fired by a customer's own system, with a key as above (outsideAvisos.ts).
  const outside = deps.outsideAvisos ? { ...deps.outsideAvisos, limiter: deps.outsideAvisos.limiter ?? new NoteLimiter({ max: OUTSIDE_AVISOS_PER_HOUR }) } : null;
  app.post('/avisos', bodyLimit({ maxSize: MAX_AVISO_BODY, onError: (c) => c.json({ error: 'too_big' }, 413) }), async (c) => {
    if (!outside) return c.json({ error: 'not_found' }, 404);
    return c.json(await fireOutsideAviso(outside, c.req.header('Authorization'), await c.req.json().catch(() => null)));
  });
  // Something that happened there, which puts an agent to work (outsideEvents.ts).
  const events = deps.outsideEvents ? { ...deps.outsideEvents, limiter: deps.outsideEvents.limiter ?? new NoteLimiter({ max: OUTSIDE_EVENTS_PER_HOUR }) } : null;
  app.post('/events', bodyLimit({ maxSize: MAX_AVISO_BODY, onError: (c) => c.json({ error: 'too_big' }, 413) }), async (c) => {
    if (!events) return c.json({ error: 'not_found' }, 404);
    return c.json(await queueOutsideEvent(events, c.req.header('Authorization'), await c.req.json().catch(() => null)));
  });

  // ghostaff.ai's «Cuéntanos tu empresa», from anyone: no key, so limited per sender and for everyone (leads.ts).
  const leads = deps.leads
    ? {
        ...deps.leads,
        perSender: deps.leads.perSender ?? new NoteLimiter({ max: LEADS_PER_SENDER }),
        overall: deps.leads.overall ?? new NoteLimiter({ max: LEADS_OVERALL }),
      }
    : null;
  app.post('/leads', bodyLimit({ maxSize: MAX_LEAD_BODY, onError: (c) => c.json({ error: 'too_big' }, 413) }), (c) => {
    if (!leads) return c.json({ error: 'not_found' }, 404);
    return handleLead(leads, c.req.raw);
  });

  // A person's own tools (Claude Code…), signed in through Supabase's OAuth server (ownTools.ts).
  const ownTools = deps.ownTools;
  if (ownTools) {
    app.get('/.well-known/oauth-protected-resource', (c) => c.json(resourceMetadata(ownTools)));
    app.get(`/.well-known/oauth-protected-resource${OWN_TOOLS_PATH}`, (c) => c.json(resourceMetadata(ownTools)));
    app.all(OWN_TOOLS_PATH, bodyLimit({ maxSize: MAX_TOOL_CALL_BYTES, onError: (c) => c.json({ error: 'too_big' }, 413) }), (c) =>
      handleOwnTools(ownTools, c.req.raw),
    );
  }

  app.use('*', async (c, next) => {
    const token = c.req.header('Authorization')?.match(/^Bearer (.+)$/)?.[1];
    let userId: string | null;
    try {
      userId = token ? await appUser(token) : null;
    } catch (e) {
      // Not «sign in first»: whoever is asking may well be signed in, and can ask again in a moment.
      log.warn('engine.auth.check.failed', { error: e });
      return c.json({ error: 'unavailable', message: 'sign-in could not be checked' }, 503);
    }
    if (!userId) return c.json({ error: 'unauthorized', message: 'sign in first' }, 401);
    c.set('userId', userId);
    c.set('accessToken', token!);
    await next();
  });

  // What the app offers in Perfil: Ghostaff's WhatsApp number and Instagram account, each when it is on
  // (whatsapp-instagram-channels.md).
  app.get('/channels', (c) =>
    c.json({
      whatsapp: channels?.whatsapp ? { number: channels.whatsapp.number } : null,
      instagram: channels?.instagram ? { username: channels.instagram.username } : null,
    }),
  );

  // The app's own errors, to the engine's log (appErrors.ts).
  const errorSends = new NoteLimiter({ max: APP_ERROR_SENDS_PER_HOUR });
  app.post('/app-errors', bodyLimit({ maxSize: MAX_APP_ERRORS_BODY, onError: (c) => c.json({ error: 'too_big' }, 413) }), async (c) => {
    if (!errorSends.take(c.get('userId'))) return c.json({ error: 'too_many' }, 429);
    return c.json({ logged: logAppErrors(c.get('userId'), await c.req.json().catch(() => null)) });
  });

  // Sends what waits in the outbox now, the caller's or not: the app asks after reading a chat whose push may be on another
  // phone of the person's (mark_thread_read). The answer waits for them (`pushes.request`, above).
  app.post('/pushes', (c) => {
    pushes?.poke();
    return c.json({ ok: true });
  });

  app.post('/cloud-account', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const { orgId, agentId } = body as { orgId?: unknown; agentId?: unknown };
    await requireOwner(deps.store, orgId, c.get('userId'));
    if (!deps.cloudAccount) throw new Refusal(503, 'not_configured', 'no tenants project for Google Cloud accounts');
    if (agentId === undefined) return c.json({ email: await deps.cloudAccount({ orgId: orgId as string, agentId: null }) });
    // An agent's own account: only one of this organisation's that an owner gave one to, so none is made for nothing.
    const access = typeof agentId === 'string' && /^[0-9a-f-]{36}$/i.test(agentId) ? await deps.agentGoogleAccess?.(orgId as string, agentId) : null;
    if (!access) throw new Refusal(404, 'no_agent', 'not an agent of this organisation');
    if (access !== 'own') throw new Refusal(409, 'not_own', 'this agent has no Google Cloud account of its own');
    return c.json({ email: await deps.cloudAccount({ orgId: orgId as string, agentId: agentId as string }) });
  });

  // «Comprobar» in Conexiones › Google Cloud: each resource asked as the account its agent uses (googleResources.ts).
  app.post('/google-cloud/check', async (c) => {
    const { orgId } = ((await c.req.json().catch(() => null)) ?? {}) as { orgId?: unknown };
    await requireOwner(deps.store, orgId, c.get('userId'));
    if (!deps.checkGoogle) throw new Refusal(503, 'not_configured', 'no tenants project for Google Cloud accounts');
    return c.json(await deps.checkGoogle(orgId as string));
  });

  app.post('/connections/ai', async (c) => {
    const body = await c.req.json().catch(() => null);
    const connection = await connectAi(deps, c.get('userId'), body);
    return c.json({ connection }, 201);
  });

  // A Claude subscription's limits for its bar in Empresa › IA, read now if nobody knows them (claudeLimits.ts). Any member.
  app.post('/connections/ai/:id/limits', async (c) => {
    const { orgId } = ((await c.req.json().catch(() => null)) ?? {}) as { orgId?: unknown };
    await requireMember(deps.store, orgId, c.get('userId'));
    if (!deps.claudeLimits) throw new Refusal(503, 'claude_unavailable', 'claude code is not available on this engine');
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Refusal(400, 'bad_request', 'name the connection');
    return c.json({ read: (await deps.claudeLimits(orgId as string, id)) !== null });
  });

  // By the connection's id; an app from before several AI accounts names the provider (connections.ts).
  app.delete('/connections/ai/:which', async (c) => {
    await disconnectAi(deps, c.get('userId'), c.req.query('org'), c.req.param('which'));
    return c.json({ ok: true });
  });

  app.post('/connections/accounts/:provider/start', async (c) => {
    const body = await c.req.json().catch(() => null);
    return c.json(await startAccountConnect(deps.accounts, c.get('userId'), c.req.param('provider'), body));
  });

  app.post('/connections/accounts/:provider/finish', async (c) => {
    const body = await c.req.json().catch(() => null);
    return c.json(await finishAccountConnect(deps.accounts, c.get('userId'), c.req.param('provider'), body));
  });

  app.delete('/connections/accounts/:provider', async (c) => {
    await disconnectAccount(deps.accounts, c.get('userId'), c.req.query('org'), c.req.param('provider'));
    return c.json({ ok: true });
  });

  // Mailboxes (mailboxes.ts), owners only: where an address's server is, then the address and its password,
  // checked with the server before anything is stored. The password is never logged nor echoed.
  const mailboxes = () => {
    if (!deps.mailboxes) throw new Refusal(503, 'unavailable', 'mailboxes are off here');
    return deps.mailboxes;
  };
  app.get('/connections/mailboxes/server', async (c) =>
    c.json(await lookupMailServer(mailboxes(), c.get('userId'), c.req.query('org'), c.req.query('address'))),
  );
  app.post('/connections/mailboxes', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'too_big', message: 'too big' }, 413) }), async (c) => {
    const m = mailboxes();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await connectMailbox(m, c.get('userId'), body), 201);
  });
  app.delete('/connections/mailboxes/:id', async (c) => {
    await disconnectMailbox(mailboxes(), c.get('userId'), c.req.query('org'), c.req.param('id'));
    return c.json({ ok: true });
  });

  // The finance connections' bodies are a few short fields: anything bigger is refused before it is read.
  const FINANCE_BODY = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'too_big', message: 'too big' }, 413) });

  // Banks (banks.ts), owners of an organisation in the card's preview only: the banks there are, the bank's sign-in,
  // then the code it sent back (through /connections/oauth/banco/callback) made a session. Nothing secret is echoed.
  const banks = () => {
    if (!deps.banks) throw new Refusal(503, 'unavailable', 'banks are off here');
    return deps.banks;
  };
  app.get('/connections/banks/list', async (c) => c.json(await listBanks(banks(), c.get('userId'), c.req.query('org'))));
  app.post('/connections/banks/start', FINANCE_BODY, async (c) => {
    const b = banks();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await startBankConnect(b, c.get('userId'), body));
  });
  app.post('/connections/banks/finish', FINANCE_BODY, async (c) => {
    const b = banks();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await finishBankConnect(b, c.get('userId'), body));
  });
  app.delete('/connections/banks/:id', async (c) => {
    await disconnectBank(banks(), c.get('userId'), c.req.query('org'), c.req.param('id'));
    return c.json({ ok: true });
  });

  // Providers read from the mails they send (myInvestorTools.ts), owners of an organisation in the card's preview only:
  // the engine picks the mailbox their mails come to. Nothing of the mailbox but its id is echoed.
  const mailSources = () => {
    if (!deps.myInvestor) throw new Refusal(503, 'unavailable', 'mail sources are off here');
    return deps.myInvestor;
  };
  app.post('/connections/mail-sources/:provider', FINANCE_BODY, async (c) => {
    const m = mailSources();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await connectMailSource(m, c.get('userId'), c.req.param('provider'), body), 201);
  });
  app.delete('/connections/mail-sources/:provider', async (c) => {
    await disconnectMailSource(mailSources(), c.get('userId'), c.req.param('provider'), c.req.query('org'));
    return c.json({ ok: true });
  });

  // Brokers signed in with the person's own login (brokers.ts), owners of an organisation in the card's preview only:
  // the phone and PIN start a login the person approves in the broker's app, then the app confirms every few seconds.
  // Nothing of the login but its pending id is echoed.
  const logins = () => {
    if (!deps.brokers) throw new Refusal(503, 'unavailable', 'logins are off here');
    return deps.brokers;
  };
  app.post('/connections/logins/:provider', FINANCE_BODY, async (c) => {
    const b = logins();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await connectLogin(b, c.get('userId'), c.req.param('provider'), body));
  });
  app.post('/connections/logins/:provider/confirm', FINANCE_BODY, async (c) => {
    const b = logins();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await confirmLogin(b, c.get('userId'), c.req.param('provider'), body));
  });
  app.post('/connections/logins/:provider/relogin', FINANCE_BODY, async (c) => {
    const b = logins();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await reloginLogin(b, c.get('userId'), c.req.param('provider'), body));
  });
  app.delete('/connections/logins/:provider', async (c) => {
    await disconnectLogin(logins(), c.get('userId'), c.req.param('provider'), c.req.query('org'));
    return c.json({ ok: true });
  });

  // Answers when the action has run: Cloud Run keeps the CPU only while a request is open.
  // A band's records from its person's own bridge app, into their own personal space (healthIngest.ts, band-bridge.md).
  app.post('/health/ingest', bodyLimit({ maxSize: MAX_INGEST_BYTES, onError: (c) => c.json({ error: 'too_big', message: 'too big' }, 413) }), async (c) => {
    if (!deps.healthIngest) throw new Refusal(503, 'unavailable', 'health ingest is off here');
    const body = await c.req.json().catch(() => null);
    return c.json(await ingestHealth(deps.healthIngest, c.get('accessToken'), body));
  });

  app.post('/actions/:id/approve', async (c) => {
    // «Editar»: the person's changes to the action's text, if any (docs/plans/ongoing/model-routing.md).
    const body = (await c.req.json().catch(() => null)) as { edits?: unknown } | null;
    return c.json(await approveAction(deps.actions, c.get('userId'), c.req.param('id'), c.get('accessToken'), body?.edits));
  });

  app.post('/actions/:id/reject', async (c) => c.json(await rejectAction(deps.actions, c.get('userId'), c.req.param('id'))));

  // «Deshacer» on a done settings card (agent-settings.md): as whoever presses it, with their session.
  app.post('/actions/:id/undo', async (c) => c.json(await undoAction(deps.actions, c.get('userId'), c.req.param('id'), c.get('accessToken'))));

  // Answers when the reply is written: Cloud Run keeps the CPU only while a request is open.
  app.post('/threads/:id/reply', async (c) => c.json(await replyInThread(deps.chat, c.get('userId'), c.req.param('id'), c.get('accessToken'))));

  // The person has just answered a decision: its agent goes on once it can no longer be taken back (recordPush.ts).
  app.post('/decisions/:id/answered', async (c) => {
    const id = c.req.param('id');
    if (!deps.recordPush || !isUuid(id)) throw new Refusal(404, 'not_found', 'no such decision');
    return c.json(await answerGiven(deps.recordPush, c.get('userId'), id));
  });

  // The agents a comment on an episode tags answer under it; as above, once they have.
  app.post('/episode-comments/:id/answer', async (c) => {
    if (!deps.episodeComments) throw new Refusal(404, 'not_found', 'no episode comments here');
    return c.json(await answerEpisodeComment(deps.chat, deps.episodeComments, c.get('userId'), c.req.param('id'), c.get('accessToken')));
  });

  // The agent goes on once the account it asked for, or the guide it started, is there; answers when its reply is written.
  app.post('/threads/:id/resume', async (c) => {
    const body = await c.req.json().catch(() => null);
    return c.json(await resumeInThread(deps.chat, c.get('userId'), c.req.param('id'), body, c.get('accessToken')));
  });

  // Guides (guides.ts): the screen reads one, asks for its next step, checks what the person typed; an owner decides a member's grant.
  const guides = () => {
    if (!deps.guides) throw new Refusal(503, 'unavailable', 'guides are off here');
    return deps.guides;
  };
  app.get('/guides/:id', async (c) => c.json(await getGuide(guides(), c.get('userId'), c.req.param('id'))));

  // Owners only: the organisation's member guides waiting for their approval, for Conexiones.
  app.get('/orgs/:orgId/guides/pending', async (c) => c.json(await pendingGuides(guides(), c.get('userId'), c.req.param('orgId'))));

  // Answers when the model has written the step. A photo above 2 MB is refused before anything else is read.
  app.post('/guides/:id/step', async (c) => {
    const g = guides();
    if (Number(c.req.header('Content-Length') ?? 0) > MAX_STEP_BODY) throw new Refusal(413, 'too_big', PHOTO_TOO_BIG);
    const raw = await c.req.text();
    if (raw.length > MAX_STEP_BODY) throw new Refusal(413, 'too_big', PHOTO_TOO_BIG);
    let body: unknown = undefined;
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
    }
    return c.json(await guideStep(g, c.get('userId'), c.req.param('id'), body));
  });

  // What the person typed: never logged, never echoed (guides.ts).
  app.post('/guides/:id/check', async (c) => {
    const g = guides();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json(await checkGuide(g, c.get('userId'), c.req.param('id'), body));
  });

  // Answers once the agent has gone on in the guide's conversation (Cloud Run keeps the CPU only while a request is open).
  app.post('/guides/:id/approve', async (c) => c.json(await approveGuide(guides(), c.get('userId'), c.req.param('id'))));

  app.post('/guides/:id/reject', async (c) => c.json(await rejectGuide(guides(), c.get('userId'), c.req.param('id'))));

  // A guided access (guides.ts), owners only: its undo text, then its removal (the credential and the row).
  app.get('/connections/guided/:id', async (c) => c.json(await guidedAccessUndo(guides(), c.get('userId'), c.req.param('id'))));
  app.delete('/connections/guided/:id', async (c) => c.json(await removeGuidedAccess(guides(), c.get('userId'), c.req.param('id'))));

  // The organisation's keys (orgSecrets.ts): a value in, never back out. Members store (theirs waits for an
  // owner); owners decide and remove. Values are never logged nor echoed, and no answer is cached.
  const keys = () => {
    if (!deps.orgSecrets) throw new Refusal(503, 'unavailable', 'keys are off here');
    return { store: deps.orgSecrets, vault: deps.vault, now: deps.now, check: deps.keyCheck };
  };
  const KEY_BODY = bodyLimit({ maxSize: 128 * 1024, onError: (c) => c.json({ error: 'value_too_long', message: 'the value is longer than 64 KB' }, 413) });
  app.post('/orgs/:orgId/secrets', KEY_BODY, async (c) => {
    const k = keys();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json({ secret: await storeSecret(k, c.get('userId'), c.req.param('orgId'), body) }, 201);
  });
  app.post('/orgs/:orgId/secrets/:name', KEY_BODY, async (c) => {
    const k = keys();
    const body = await c.req.json().catch(() => null);
    c.header('Cache-Control', 'no-store');
    return c.json({ secret: await replaceSecret(k, c.get('userId'), c.req.param('orgId'), c.req.param('name'), body) });
  });
  app.post('/orgs/:orgId/secrets/:name/approve', async (c) => c.json(await approveSecret(keys(), c.get('userId'), c.req.param('orgId'), c.req.param('name'))));
  app.post('/orgs/:orgId/secrets/:name/reject', async (c) => c.json(await rejectSecret(keys(), c.get('userId'), c.req.param('orgId'), c.req.param('name'))));
  app.delete('/orgs/:orgId/secrets/:name', async (c) => c.json(await removeSecret(keys(), c.get('userId'), c.req.param('orgId'), c.req.param('name'))));

  // Files in the chat (files.ts): the name and caption come in headers, URI-encoded; the bytes are the body.
  const header = (c: Context<Env>, name: string) => {
    const raw = c.req.header(name);
    try {
      return raw ? decodeURIComponent(raw) : undefined;
    } catch {
      return undefined;
    }
  };
  const incomingFile = (c: Context<Env>): IncomingFile => {
    sameSender(c.get('userId'), c.req.query('sender'));
    return {
      contentType: c.req.header('Content-Type'),
      contentLength: c.req.header('Content-Length'),
      body: c.req.raw.body,
      name: header(c, 'X-File-Name'),
      caption: header(c, 'X-Caption'),
      quote: c.req.query('quote'),
      width: c.req.query('width'),
      height: c.req.query('height'),
      id: c.req.query('id'),
    };
  };
  app.post('/threads/:id/files', async (c) => c.json(await sendFile(fileDeps, c.get('userId'), c.req.param('id'), incomingFile(c), c.get('accessToken')), 201));
  // The same to an agent, whose chat it opens.
  app.post('/agents/:id/files', async (c) => c.json(await sendFileToAgent(fileDeps, c.get('userId'), c.req.param('id'), incomingFile(c)), 201));
  // What a person shares from another app (shares.ts, share-sheet.md): multipart, a comment and up to ten files.
  app.post('/agents/:id/shares', async (c) =>
    c.json(
      await shareWithAgent(
        fileDeps,
        c.get('userId'),
        c.req.param('id'),
        { contentType: c.req.header('Content-Type'), contentLength: c.req.header('Content-Length'), body: c.req.raw.body },
        c.get('accessToken'),
      ),
      201,
    ),
  );
  // `?mention=<agent id>`, repeated: agents tagged before recording (general-chat.md, decision 6).
  const incoming = (c: Context<Env>): IncomingNote => {
    sameSender(c.get('userId'), c.req.query('sender'));
    return {
      contentType: c.req.header('Content-Type'),
      contentLength: c.req.header('Content-Length'),
      body: c.req.raw.body,
      durationMs: c.req.query('durationMs'),
      mentions: c.req.queries('mention') ?? [],
      waveform: c.req.query('waveform'),
      quote: c.req.query('quote'),
      id: c.req.query('id'),
    };
  };
  app.post('/agents/:id/voice-notes', async (c) =>
    c.json({ message: await sendVoiceNote(voice, c.get('userId'), c.req.param('id'), incoming(c)) }, 201),
  );
  // A note spoken on a card, back as text for its note box; nothing is kept (dictation.ts).
  app.post('/orgs/:id/dictation', async (c) => {
    const asPerson = deps.chat.asPerson;
    if (!asPerson) return c.json({ error: 'dictation_off' }, 503);
    const note = { contentType: c.req.header('Content-Type'), contentLength: c.req.header('Content-Length'), body: c.req.raw.body };
    return c.json(await dictate({ ...voice, asPerson }, c.get('userId'), c.get('accessToken'), c.req.param('id'), note));
  });
  // A note in a chat by its id: General, the people's chat (general-chat.md).
  app.post('/threads/:id/voice-notes', async (c) =>
    c.json({ message: await sendVoiceNoteToThread(voice, c.get('userId'), c.req.param('id'), incoming(c)) }, 201),
  );

  // A voice note of an imported chat (importNotes.ts): the audio and whose it is, one per request. Answers once it is transcribed.
  app.post('/orgs/:orgId/imported-notes', bodyLimit({ maxSize: MAX_NOTE_BODY, onError: (c) => c.json({ error: 'too_large', message: 'too big' }, 413) }), async (c) => {
    const form = await c.req.formData().catch(() => null);
    if (!form) throw new Refusal(400, 'bad_request', 'a form is required');
    return c.json(await importVoiceNote(importDeps, c.get('userId'), c.req.param('orgId'), form));
  });

  // Your profile photo (avatars.ts): the bytes in, its path out; or none again.
  app.post('/me/avatar', async (c) =>
    c.json(await setAvatar(deps.avatars, c.get('userId'), { contentType: c.req.header('Content-Type'), contentLength: c.req.header('Content-Length'), body: c.req.raw.body }), 201),
  );
  app.delete('/me/avatar', async (c) => c.json(await removeAvatar(deps.avatars, c.get('userId'))));

  /** An agent's photo and the record it lives in, for whoever may talk to the agent; a refusal otherwise. */
  const photoOf = async (agentId: string, userId: string) => {
    if (!deps.chat.photos || !deps.photoRecord) throw new Refusal(503, 'photos_off', 'photos are not configured on this engine');
    const agent = await deps.chat.chat.agent(agentId);
    if (!agent || (await deps.chat.chat.levelFor(agentId, userId)) !== 'talk') throw new Refusal(403, 'not_allowed', 'you may not answer for this agent');
    if (!agent.slug) throw new Refusal(409, 'no_photo', 'this agent has no photo');
    const repo = await deps.photoRecord(agent.orgId);
    if (!repo) throw new Refusal(409, 'no_record', 'this organisation has no record this engine reaches');
    return { photos: deps.chat.photos, repo, agent: { ...agent, slug: agent.slug } };
  };

  // A person's answer to the block an agent proposes for its photo (photo.ts, agent-photo.md PR 3):
  // whoever may talk to the agent, into its record wherever it is.
  app.post('/agents/:id/photo/proposal', async (c) => {
    const userId = c.get('userId');
    const agentId = c.req.param('id');
    const body = (await c.req.json().catch(() => null)) as { title?: unknown; answer?: unknown } | null;
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const answer = body?.answer === 'add' || body?.answer === 'decline' ? body.answer : null;
    if (!title || !answer) throw new Refusal(400, 'bad_request', 'title and answer (add or decline) are required');
    const { photos, repo, agent } = await photoOf(agentId, userId);
    try {
      await answerPhotoProposal(photos, repo, { orgId: agent.orgId, agentId, agentName: agent.name, slug: agent.slug, userId }, title, answer);
    } catch (e) {
      if (e instanceof ProposalRefusal) throw new Refusal(409, 'proposal_changed', e.message);
      throw e;
    }
    return c.json({ ok: true });
  });

  // A person puts a block of an agent's photo away, or brings it back (photo.ts): whoever may talk to the agent.
  app.post('/agents/:id/photo/block', async (c) => {
    const userId = c.get('userId');
    const agentId = c.req.param('id');
    const body = (await c.req.json().catch(() => null)) as { title?: unknown; kind?: unknown; move?: unknown } | null;
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const move = body?.move === 'archive' || body?.move === 'restore' ? body.move : null;
    if (!title || !move || !isBlockKind(body?.kind)) throw new Refusal(400, 'bad_request', 'title, kind and move (archive or restore) are required');
    const { photos, repo, agent } = await photoOf(agentId, userId);
    try {
      await movePhotoBlock(photos, repo, { orgId: agent.orgId, agentId, agentName: agent.name, slug: agent.slug, userId }, { title, kind: body.kind }, move);
    } catch (e) {
      if (e instanceof ProposalRefusal) throw new Refusal(409, 'photo_changed', e.message);
      throw e;
    }
    return c.json({ ok: true });
  });

  // A person changes how an agent's widgets look, or their order (photo.ts, widget-look.md): whoever may talk to the agent.
  app.post('/agents/:id/photo/settings', async (c) => {
    const userId = c.get('userId');
    const agentId = c.req.param('id');
    let change: WidgetChange;
    try {
      change = readWidgetChange(await c.req.json().catch(() => null));
    } catch (e) {
      throw new Refusal(400, 'bad_request', e instanceof Error ? e.message : String(e));
    }
    const { photos, repo, agent } = await photoOf(agentId, userId);
    try {
      await changeWidgets(photos, repo, { orgId: agent.orgId, agentId, agentName: agent.name, slug: agent.slug, userId }, change);
    } catch (e) {
      if (e instanceof ProposalRefusal) throw new Refusal(409, 'photo_changed', e.message);
      throw e;
    }
    return c.json({ ok: true });
  });

  // A memory store from the app (memoryEdits.ts, agent-memory.md decision 5): whoever may see the store reads its
  // history; owners correct, forget and restore. Empresa is the organisation's; an agent's follows the agent.
  const memoryOf = async (c: Context<Env>, edit: boolean) => {
    const memory = deps.chat.memory;
    if (!memory) throw new Refusal(503, 'memory_off', 'the memory is not configured on this engine');
    const userId = c.get('userId');
    const agentId = c.req.param('agentId');
    let orgId: string;
    let place: MemoryPlace;
    if (agentId !== undefined) {
      if (!/^[0-9a-f-]{36}$/i.test(agentId)) throw new Refusal(400, 'bad_request', 'agent must be a uuid');
      const agent = await deps.chat.chat.agent(agentId);
      // An agent you may not see reads the same as one that doesn't exist.
      if (!agent || !agent.slug || (await deps.chat.chat.levelFor(agentId, userId)) === 'none') throw new Refusal(404, 'not_found', 'no such agent');
      orgId = agent.orgId;
      place = { agentId, slug: agent.slug };
    } else {
      orgId = c.req.param('orgId')!;
      place = COMPANY_STORE;
    }
    await (edit ? requireOwner : requireMember)(deps.store, orgId, userId);
    const repo = await memory.repoFor(orgId);
    if (!repo) throw new Refusal(409, 'no_record', 'this organisation has no record this engine reaches');
    return { memory, repo, orgId, place, userId };
  };
  const memoryRefusals = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof MemoryEditRefusal) throw new Refusal(e.status, e.code, e.message);
      throw e;
    }
  };
  for (const base of ['/orgs/:orgId/memory', '/agents/:agentId/memory']) {
    app.get(`${base}/history`, async (c) => {
      const m = await memoryOf(c, false);
      return c.json({ versions: await memoryRefusals(() => memoryHistory(m.repo, m.place, c.req.query('path'))) });
    });
    app.get(`${base}/version`, async (c) => {
      const m = await memoryOf(c, false);
      return c.json(await memoryRefusals(() => memoryVersion(m.repo, m.place, c.req.query('path'), c.req.query('commit'))));
    });
    app.post(`${base}/edit`, bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: 'too_big', message: 'too big' }, 413) }), async (c) => {
      const body = (await c.req.json().catch(() => null)) as { path?: unknown; content?: unknown; base?: unknown } | null;
      if (!body) throw new Refusal(400, 'bad_request', 'a JSON body is required');
      const m = await memoryOf(c, true);
      const done = await memoryRefusals(() =>
        editMemory(m.memory, m.repo, { orgId: m.orgId, place: m.place, userId: m.userId }, { path: body.path, content: body.content, base: body.base }),
      );
      log.info('engine.memory.edit.ok', { orgId: m.orgId, agentId: m.place.agentId, forgot: done.sha === null });
      return c.json(done);
    });
  }

  // The organisation's plan (plan.ts, roadmap.md): any member, through the record. Giving a task to an agent
  // takes being able to talk to it, as writing to it does.
  const planOf = async (c: Context<Env>) => {
    const plan = deps.plan;
    if (!plan) throw new Refusal(503, 'plan_off', 'the plan is not configured on this engine');
    const orgId = c.req.param('orgId')!;
    const userId = c.get('userId');
    const member = await requireMember(deps.store, orgId, userId);
    const repo = await plan.repoFor(orgId);
    if (!repo) throw new Refusal(409, 'no_record', 'this organisation has no record this engine reaches');
    const author: PersonAuthor = { orgId, userId, name: member.displayName, mayGive: async (agentId) => (await deps.chat.chat.levelFor(agentId, userId)) === 'talk' };
    return { plan, repo, author };
  };
  const planWork = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof PlanRefusal) throw new Refusal(e.status, e.code, e.message);
      throw e;
    }
  };
  const PLAN_BODY = bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: 'too_big', message: 'too big' }, 413) });
  const json = (c: Context<Env>) => c.req.json().catch(() => null) as Promise<unknown>;
  app.post('/orgs/:orgId/plan/tasks', PLAN_BODY, async (c) => {
    const input = await planWork(async () => parseNewTask(await json(c)));
    const { plan, repo, author } = await planOf(c);
    return c.json(await planWork(() => createTask(plan, repo, author, input)), 201);
  });
  app.patch('/orgs/:orgId/plan/tasks/:id', PLAN_BODY, async (c) => {
    const id = await planWork(async () => planRecordId(c.req.param('id')));
    const patch = await planWork(async () => parseTaskPatch(await json(c)));
    const { plan, repo, author } = await planOf(c);
    await planWork(() => updateTask(plan, repo, author, id, patch));
    return c.json({ ok: true });
  });
  app.delete('/orgs/:orgId/plan/tasks/:id', async (c) => {
    const id = await planWork(async () => planRecordId(c.req.param('id')));
    const { plan, repo, author } = await planOf(c);
    await planWork(() => deleteTask(plan, repo, author, id));
    return c.json({ ok: true });
  });
  app.post('/orgs/:orgId/plan/proposals', PLAN_BODY, async (c) => {
    const answer = await planWork(async () => parseProposalAnswer(await json(c)));
    const { plan, repo, author } = await planOf(c);
    await planWork(() => answerProposals(plan, repo, author, answer));
    return c.json({ ok: true });
  });
  app.post('/orgs/:orgId/plan/milestones', PLAN_BODY, async (c) => {
    const input = await planWork(async () => parseNewMilestone(await json(c)));
    const { plan, repo, author } = await planOf(c);
    return c.json(await planWork(() => createMilestone(plan, repo, author, input)), 201);
  });
  app.patch('/orgs/:orgId/plan/milestones/:id', PLAN_BODY, async (c) => {
    const id = await planWork(async () => planRecordId(c.req.param('id')));
    const patch = await planWork(async () => parseMilestonePatch(await json(c)));
    const { plan, repo, author } = await planOf(c);
    await planWork(() => updateMilestone(plan, repo, author, id, patch));
    return c.json({ ok: true });
  });
  // A Trello board's JSON export, as it was downloaded: its cards become proposals.
  app.post('/orgs/:orgId/plan/trello', bodyLimit({ maxSize: PLAN_LIMITS.trelloBytes, onError: (c) => c.json({ error: 'too_big', message: 'too big' }, 413) }), async (c) => {
    const { plan, repo, author } = await planOf(c);
    const exported = await json(c);
    if (exported === null) throw new Refusal(400, 'bad_request', 'the board\'s JSON export is required');
    return c.json(await planWork(() => importTrello(plan, repo, author, exported)));
  });

  // A company's logo (orgLogos.ts): an owner's, set as them so the database checks it.
  const asOwner = async (c: { get(k: 'userId' | 'accessToken'): string }, orgId: string) => {
    await requireOwner(deps.store, orgId, c.get('userId'));
    if (!deps.chat.asPerson) throw new Refusal(503, 'logos_off', 'logos are not configured on this engine');
    return deps.chat.asPerson(c.get('accessToken'));
  };
  app.post('/orgs/:orgId/logo', async (c) => {
    const orgId = c.req.param('orgId');
    const person = await asOwner(c, orgId);
    return c.json(await setLogo(deps.logos, person, orgId, { contentType: c.req.header('Content-Type'), contentLength: c.req.header('Content-Length'), body: c.req.raw.body }), 201);
  });
  app.delete('/orgs/:orgId/logo', async (c) => {
    const orgId = c.req.param('orgId');
    return c.json(await removeLogo(deps.logos, await asOwner(c, orgId), orgId));
  });

  // A link's preview (chat-like-whatsapp.md, phase 4): any signed-in person; only public pages.
  app.get('/link-preview', async (c) => c.json(await linkPreview(c.req.query('url'))));

  // The videos and pictures on a card, for whoever sees the card (card-media.md).
  app.get('/cards/:kind/:id/media', async (c) => {
    if (!deps.cardMedia) return c.json({ error: 'media_off' }, 503);
    return c.json(await cardMediaLinks(deps.cardMedia, c.get('accessToken'), c.req.param('kind'), c.req.param('id')));
  });

  // Deleting your own message for everyone, its audio too (chat-like-whatsapp.md, phase 2).
  app.delete('/messages/:id', async (c) => c.json(await deleteMessage(voice, c.get('userId'), c.req.param('id'))));

  // Answers when the agent has answered: Cloud Run keeps the CPU only while a request is open.
  app.post('/voice-notes/:id/transcribe', async (c) =>
    c.json(await transcribeVoiceNote(voice, c.get('userId'), c.req.param('id'), c.get('accessToken'))),
  );

  app.post('/agents/:id/hello', async (c) => c.json(await agentHello(deps.chat, c.get('userId'), c.req.param('id')), 201));
  // «Que empiece» on «Nuevo agente» (agentDrafts.ts): the draft becomes the agent, as the person.
  app.post('/agent-drafts/:id/start', async (c) =>
    c.json(
      await startDraft(
        {
          asPerson: deps.chat.asPerson,
          repoFor: deps.chat.memory ? (orgId) => deps.chat.memory!.repoFor(orgId) : undefined,
          memberName: deps.chat.memory ? (orgId, userId) => deps.chat.memory!.memberName(orgId, userId) : undefined,
        },
        c.get('userId'),
        c.get('accessToken'),
        c.req.param('id'),
      ),
      201,
    ),
  );
  // «Probar» on «Nuevo agente» (agentTrial.ts): the draft runs once with only the tools that read.
  app.post('/agent-drafts/:id/trial', async (c) => c.json(await trialDraft(deps.chat, c.get('userId'), c.get('accessToken'), c.req.param('id'))));
  // Dirección offers its interview to a space that never had one (interviewTurns.ts).
  app.post('/agents/:id/interview', async (c) => c.json(await offerInterview(deps.chat, c.get('userId'), c.req.param('id'))));

  app.onError((e, c) => {
    if (e instanceof Refusal) return c.json({ error: e.code, message: e.message }, e.status);
    // Never echo an unexpected error: it could carry a key from the request. The log gets it, redacted (log.ts).
    log.error('engine.request.failed', { method: c.req.method, route: routeOf(c), status: 500, orgId: orgOf(c), error: e });
    return c.json({ error: 'failed', message: 'something went wrong' }, 500);
  });

  return Object.assign(app, { injectWebSocket });
}
