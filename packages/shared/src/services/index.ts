import { type Db, rowAs, rowsAs } from '../db';
import { listHeldQuestions } from './questionsADay';
import { normalizeLink } from './links';
import { type AgentAppearance, appearanceFrom, GHOST_PARTS_BUCKET, type GhostPart, ghostPartsFrom } from '../appearance';
import type { AppError, AppErrorSource } from '../appErrors';
import { keepSubscribed, type RealtimeTrouble } from './realtime';
import { type AiPick, aiPickFrom, type AiUsageDay, limitsFromRow } from '../aiUsage';
import type { AccountProvider } from '../connectors';
import type { ConnectMailboxInput, MailServerLookup } from '../mail';
import type { ScheduleWhen } from '../schedule';
import type { GuideAnswer, GuideCheckOutcome, GuideCheckValues, GuidePhoto, GuideStatus, GuideStep, GuideView, PendingGuide } from '../guides';
import type {
  CardOrigin,
  AccountConnectResult,
  LoginConfirmResult,
  Agent,
  AgentAccess,
  ChatMember,
  AgentGhost,
  AgentLevel,
  AgentRun,
  AgentGoogleAccess,
  AgentRunner,
  AiProvider,
  ClaudeSessionEvent,
  Answer,
  ConnectAiInput,
  Connection,
  OrgSecret,
  Decision,
  DecisionAgent,
  DecisionOption,
  DecisionSource,
  Department,
  DevicePlatform,
  MembershipRole,
  MyInvitation,
  MyOrganization,
  NewAgent,
  NewOrganization,
  Organization,
  OrganizationKind,
  PendingInvitation,
  Profile,
} from '../models';
import { ACTION_KIND, ASKS_FOR, PROPOSAL_KIND } from '../models';
import { parseStepItems } from '../steps';
import { type ChatMessage, type ChatThread, type DocumentPart, isDecisionQuotePart, type MessagePart, type OrgMember, type Reaction, waveformToDigits } from '../chat';
import { isTeamDuty, type Routine, type RoutineWhen, type Weekday } from '../routines';
import type { AgentDraft, RoutineDraft } from '../agentDrafts';
import { INTERVIEW_STATUSES, type InterviewStatus, type SpaceInterview } from '../interview';
import { checkInOf, isCheckInKey, type CheckInKey } from '../checkIns';
import type { GoogleAccessFound, GoogleNeed, GoogleResource } from '../googleResources';
import type { SpaceGrowth } from '../growth';
import { isWayKey, WAY_ANSWERS, type WayAnswer, type WayInRow, type WayKey } from '../waysIn';
import { type Block, blockTitle, drawableBlock, drawableBlocks } from '../blocks';
import { playableMedia } from '../media';
import { type AgentPhoto, type AgentPhotoDay, MAX_PHOTO_DAYS, type PhotoProposal, type SkippedBlock } from '../photo';
import type { Tray, TrayAction, TrayItem, TrayItemContent } from '../trays';
import type { Episode, EpisodeAudio, EpisodeComment, EpisodeProgress, EpisodeSection, Program } from '../programs';
import type { Collection, CollectionItem, CollectionItemContent, CollectionStage } from '../collections';
import {
  isPlanSourceStage,
  isPlanState,
  type CodeEvidence,
  type CodePullEvidence,
  type NewPlanMilestone,
  type NewPlanTask,
  type Plan,
  PLAN_ORIGIN_KINDS,
  type PlanMilestone,
  type PlanMilestonePatch,
  type PlanOrigin,
  type PlanTaskSource,
  type PlanOwner,
  type PlanProposalAnswer,
  type PlanTask,
  type PlanTaskPatch,
  type TrelloImportResult,
} from '../plan';
import type { ImportPlan } from '../chatImport';
import { AGENT_MEMORY_DIR, agentMemoryDir, COMPANY_MEMORY_DIR, memoryPath } from '../memory';
import { groupRecordFolder, type RecordEntry, type RecordRow } from '../recordBrowse';
import { KEY_KNOWLEDGE_PATH, type KeyKnowledge, parseKeyKnowledge } from '../record/keyKnowledge';
import type { WidgetChange } from '../record/widgetSettings';
import { drawableWidgetSettings } from '../widgets';

export type { KeyItem, KeyKnowledge } from '../record/keyKnowledge';
import type { UsageAttrs, UsageEvent } from '../usage';

// The only place the app talks to the database. Screens, hooks and components
// call these functions, never `supabase.from(...)` (the same rule as
// cultuvilla/app's service layer): one place per table to check, cache or
// migrate. Every read here runs as the signed-in person, so row-level security
// decides what comes back; nothing here filters by organisation for safety,
// only for the screen.

export interface DecisionRow {
  id: string;
  org_id: string;
  record_id: string;
  source_path: string;
  /** Left by a removed agent some member could not see (20261223890000_decision_access.sql): read by the sync only. */
  owners_only?: boolean;
  area: string;
  kind: string;
  question: string;
  context: string;
  proposed_by: string;
  created_on: string;
  rule_proposal: string | null;
  recommendation: string | null;
  if_yes: string | null;
  if_no: string | null;
  quote: string | null;
  sources: DecisionSource[] | null;
  due_on: string | null;
  options: DecisionOption[] | null;
  recommended_option: string | null;
  high_stakes: boolean | null;
  to_do?: boolean | null;
  asks_for?: string | null;
  /** Absent from a select made before the column (an app that doesn't ask for it). */
  blocks?: unknown;
  media?: unknown;
  detail?: string | null;
  agent_id: string | null;
  /** Embedded from agents through agent_id, its appearance as stored. */
  agent?: (Omit<DecisionAgent, 'appearance'> & { appearance?: unknown }) | null;
  answer: Answer | null;
  answer_option: string | null;
  answered_by_name: string | null;
  answered_at: string | null;
  answer_note: string | null;
  answer_text: string | null;
  answer_source: 'record' | 'app' | null;
  written_back_at: string | null;
  closed_at: string | null;
  origin_message?: string | null;
  owner_signs?: boolean | null;
}

/** An agent embedded in a row (a decision's, a tray's, a program's), its appearance read tolerantly. */
function agentJoined<A extends { appearance?: unknown }>(a: A | null | undefined): (Omit<A, 'appearance'> & { appearance: AgentAppearance | null }) | null {
  return a ? { ...a, appearance: appearanceFrom(a.appearance) } : null;
}

export function decisionFromRow(r: DecisionRow): Decision {
  return {
    id: r.id,
    orgId: r.org_id,
    recordId: r.record_id,
    sourcePath: r.source_path,
    area: r.area,
    kind: r.kind,
    question: r.question,
    context: r.context,
    proposedBy: r.proposed_by,
    createdOn: r.created_on,
    ruleProposal: r.rule_proposal,
    recommendation: r.recommendation,
    ifYes: r.if_yes,
    ifNo: r.if_no,
    quote: r.quote,
    sources: r.sources ?? [],
    dueOn: r.due_on,
    options: r.options ?? [],
    recommendedOption: r.recommended_option ?? null,
    highStakes: !!r.high_stakes,
    toDo: !!r.to_do,
    asksFor: ASKS_FOR.find((a) => a === r.asks_for) ?? null,
    ownerSigns: !!r.owner_signs,
    blocks: drawableBlocks(r.blocks),
    media: playableMedia(r.media),
    detail: r.detail ?? null,
    agent: agentJoined(r.agent),
    answer:
      r.answer && r.answered_at
        ? {
            answer: r.answer,
            byName: r.answered_by_name ?? '',
            at: r.answered_at,
            note: r.answer_note,
            signedText: r.answer_text,
            source: r.answer_source ?? 'record',
            option: r.answer_option ?? null,
            writtenBackAt: r.written_back_at,
          }
        : null,
    closedAt: r.closed_at,
    origin: r.origin_message ? { messageId: r.origin_message } : null,
  };
}

const DECISION_COLUMNS =
  'id, org_id, record_id, source_path, area, kind, question, context, proposed_by, created_on, rule_proposal, recommendation, if_yes, if_no, quote, sources, due_on, options, recommended_option, high_stakes, to_do, asks_for, blocks, media, detail, agent_id, agent:agents(id, name, ghost, appearance), answer, answer_option, answered_by_name, answered_at, answer_note, answer_text, answer_source, written_back_at, closed_at, origin_message, owner_signs';

interface MembershipWithOrg {
  role: MembershipRole;
  display_name: string;
  organizations: { id: string; slug: string; name: string; kind: OrganizationKind; logo_path: string | null; preview_connectors: string[] | null } | null;
}

/** Your spaces as the switcher lists them: your personal space first, then by name. */
export function sortSpaces(list: MyOrganization[]): MyOrganization[] {
  return [...list].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'es') : a.kind === 'personal' ? -1 : 1));
}

/** The organisations the signed-in person belongs to: personal first, then by name. */
export async function listMyOrganizations(client: Db, userId: string): Promise<MyOrganization[]> {
  const { data, error } = await client
    .from('memberships')
    .select('role, display_name, organizations ( id, slug, name, kind, logo_path, preview_connectors )')
    .eq('user_id', userId);
  if (error) throw error;
  const spaces = rowsAs<MembershipWithOrg>()(data).flatMap((m) =>
    m.organizations
      ? [{ id: m.organizations.id, slug: m.organizations.slug, name: m.organizations.name, kind: m.organizations.kind, logoPath: m.organizations.logo_path, previewConnectors: m.organizations.preview_connectors ?? [], role: m.role, displayName: m.display_name }]
      : [],
  );
  return sortSpaces(spaces);
}

/** Where the share sheet sends things (share-sheet.md): a space and its main agent, Dirección. */
export interface ShareTarget {
  orgId: string;
  orgName: string;
  kind: OrganizationKind;
  agentId: string;
  agentName: string;
}

/**
 * The spaces the person can share to, in the switcher's order (personal
 * first): each with its main agent, when they may talk to it.
 */
export async function listShareTargets(client: Db, userId: string): Promise<ShareTarget[]> {
  const spaces = await listMyOrganizations(client, userId);
  if (!spaces.length) return [];
  const { data, error } = await client
    .from('agents')
    .select('id, org_id, name')
    .eq('is_main', true)
    .in(
      'org_id',
      spaces.map((s) => s.id),
    );
  if (error) throw error;
  const mains = new Map(rowsAs<{ id: string; org_id: string; name: string }>()(data).map((a) => [a.org_id, a]));
  const levels = await Promise.all(spaces.map((s) => (mains.has(s.id) ? myAgentLevels(client, s.id) : Promise.resolve({} as Record<string, AgentLevel>))));
  return spaces.flatMap((s, i) => {
    const main = mains.get(s.id);
    return main && levels[i]![main.id] === 'talk' ? [{ orgId: s.id, orgName: s.name, kind: s.kind, agentId: main.id, agentName: main.name }] : [];
  });
}

/** The organisation's open decisions: unanswered first, then newest first. */
export async function listOpenDecisions(client: Db, orgId: string): Promise<Decision[]> {
  const { data, error } = await client
    .from('decisions')
    .select(DECISION_COLUMNS)
    .eq('org_id', orgId)
    .is('closed_at', null)
    .order('created_on', { ascending: false });
  if (error) throw error;
  return sortInbox(rowsAs<DecisionRow>()(data).map(decisionFromRow));
}

/** What the organisation has answered, newest answer first: the app's Registro. */
export async function listDecidedDecisions(client: Db, orgId: string, limit = 100): Promise<Decision[]> {
  const { data, error } = await client
    .from('decisions')
    .select(DECISION_COLUMNS)
    .eq('org_id', orgId)
    .not('answer', 'is', null)
    .order('answered_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return rowsAs<DecisionRow>()(data).map(decisionFromRow);
}

/** A file of the organisation's memory, as the app shows it (business-brain.md); the record is its master. */
export interface MemoryNote {
  /** Inside the store, e.g. `proveedores/gestoria.md`. */
  path: string;
  content: string;
  /** Its blob in the record: what a correction or «Olvidar» says it started from. */
  sha: string;
  updatedAt: string;
  /** As its last commit signs it («Secretaría (por Ana)»); null when it came from the record another way. */
  updatedBy: string | null;
}

/** A file of a store as its list shows it, without its text. */
export type MemoryEntry = Omit<MemoryNote, 'content' | 'sha'>;

/**
 * The memory files of one folder of the record's copy (`record_files`, every-agent-answers-in-chat.md
 * decision 7): its Markdown files with text, `memoria/empresa/` or `memoria/agentes/<slug>/`, by their
 * path inside it. Row-level security decides who reads them.
 */
const memoryFiles = <const C extends string>(client: Db, orgId: string, folder: string, columns: C) =>
  client
    .from('record_files')
    .select(columns)
    .eq('org_id', orgId)
    .like('path', `${folder.replace(/[\\%_]/g, '\\$&')}%`)
    .ilike('path', '%.md')
    .not('content', 'is', null);

type MemoryRow = { path: string; content: string; sha: string; updated_at: string; updated_by: string | null };

/** A store's files, the latest changed first, without each file's text. */
async function listStore(client: Db, orgId: string, folder: string): Promise<MemoryEntry[]> {
  const { data, error } = await memoryFiles(client, orgId, folder, 'path, updated_at, updated_by')
    .order('updated_at', { ascending: false })
    .limit(1000);
  if (error) throw error;
  return rowsAs<Omit<MemoryRow, 'content' | 'sha'>>()(data).flatMap((r) => {
    const path = r.path.slice(folder.length);
    return memoryPath(path) === path ? [{ path, updatedAt: r.updated_at, updatedBy: r.updated_by }] : [];
  });
}

/** One file of a store, or null when it isn't there (or no longer, or the person may not read it). */
async function readStore(client: Db, orgId: string, folder: string, path: string): Promise<MemoryNote | null> {
  const { data: read, error } = await client
    .from('record_files')
    .select('path, content, sha, updated_at, updated_by')
    .eq('org_id', orgId)
    .eq('path', `${folder}${path}`)
    .not('content', 'is', null)
    .maybeSingle();
  if (error) throw error;
  const data = rowAs<MemoryRow>()(read);
  return data ? { path, content: data.content, sha: data.sha, updatedAt: data.updated_at, updatedBy: data.updated_by } : null;
}

/** Where an agent's memory is, by its slug; null when the person may not see the agent (or it has no slug). */
async function agentStore(client: Db, agentId: string): Promise<{ orgId: string; folder: string } | null> {
  const { data: read, error } = await client.from('agents').select('org_id, slug').eq('id', agentId).maybeSingle();
  if (error) throw error;
  const data = rowAs<{ org_id: string; slug: string | null }>()(read);
  return data?.slug ? { orgId: data.org_id, folder: `${agentMemoryDir(data.slug)}/` } : null;
}

/** The organisation's memory, the latest changed first, without each file's text. */
export async function listMemories(client: Db, orgId: string): Promise<MemoryEntry[]> {
  return listStore(client, orgId, `${COMPANY_MEMORY_DIR}/`);
}

/** One file of the organisation's memory, or null when it isn't there (or no longer). */
export async function readMemory(client: Db, orgId: string, path: string): Promise<MemoryNote | null> {
  return readStore(client, orgId, `${COMPANY_MEMORY_DIR}/`, path);
}

/** One agent's own memory (agent-context.md PR 2), the latest changed first, without each file's text. Row-level security: whoever may see the agent. */
export async function listAgentMemories(client: Db, agentId: string): Promise<MemoryEntry[]> {
  const store = await agentStore(client, agentId);
  return store ? listStore(client, store.orgId, store.folder) : [];
}

/** One file of an agent's own memory, or null when it isn't there (or the person may not see the agent). */
export async function readAgentMemory(client: Db, agentId: string, path: string): Promise<MemoryNote | null> {
  const store = await agentStore(client, agentId);
  return store ? readStore(client, store.orgId, store.folder, path) : null;
}

// «Cerebro» (agent-memory.md decisions 9–13): the whole record's copy, read-only, and what the memory
// learned last. Row-level security on `record_files` decides who reads what, an agent's folders
// following the agent.

/** How much the record's copy holds: every file, and those that changed in it the last 7 days. */
export interface RecordSummary {
  files: number;
  changedThisWeek: number;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** How many files of the record the person may read, and how many of them changed this week. */
export async function recordSummary(client: Db, orgId: string, now: Date = new Date()): Promise<RecordSummary> {
  const counted = () => client.from('record_files').select('path', { count: 'exact', head: true }).eq('org_id', orgId);
  const [all, week] = await Promise.all([counted(), counted().gte('updated_at', new Date(now.getTime() - WEEK_MS).toISOString())]);
  if (all.error) throw all.error;
  if (week.error) throw week.error;
  if (all.count === null || week.count === null) throw new Error('No ha llegado cuántos archivos tiene el registro.');
  return { files: all.count, changedThisWeek: week.count };
}

/** A file of the memory that changed, as «Lo último que ha aprendido» lists it, with the store it opens in. */
export interface LearnedEntry {
  /** Inside its store, e.g. `facturas/2026-10-acme.md` or `lecciones.md`. */
  path: string;
  store: { orgId: string } | { agentId: string; agentName: string };
  updatedAt: string;
  updatedBy: string | null;
}

const AGENT_NOTE = new RegExp(`^${AGENT_MEMORY_DIR}/([^/]+)/(.+)$`);

/**
 * The memory's files that changed last, the organisation's and every agent's the person may see,
 * the latest first, `max` at most. An agent's file whose agent the person can't see, or whose agent
 * is gone, is left out.
 */
export async function recentLearning(client: Db, orgId: string, max = 8): Promise<LearnedEntry[]> {
  const [files, agents] = await Promise.all([
    memoryFiles(client, orgId, 'memoria/', 'path, updated_at, updated_by')
      .order('updated_at', { ascending: false })
      .limit(Math.max(max, 1) * 4),
    client.from('agents').select('id, name, slug').eq('org_id', orgId),
  ]);
  if (files.error) throw files.error;
  if (agents.error) throw agents.error;
  const bySlug = new Map((agents.data ?? []).flatMap((a) => (a.slug ? [[a.slug, a] as const] : [])));
  const company = `${COMPANY_MEMORY_DIR}/`;
  const out: LearnedEntry[] = [];
  for (const r of files.data ?? []) {
    const base = { updatedAt: r.updated_at, updatedBy: r.updated_by };
    if (r.path.startsWith(company)) {
      const path = r.path.slice(company.length);
      if (memoryPath(path) === path) out.push({ ...base, path, store: { orgId } });
    } else {
      const m = AGENT_NOTE.exec(r.path);
      const agent = m ? bySlug.get(m[1]!) : undefined;
      if (agent && memoryPath(m![2]!) === m![2]) out.push({ ...base, path: m![2]!, store: { agentId: agent.id, agentName: agent.name } });
    }
    if (out.length >= max) break;
  }
  return out;
}

const RECORD_PAGE = 1000;
/** The most files a folder's listing reads; past it the listing fails rather than show part of the folder. */
export const MAX_RECORD_LISTING = 20_000;

/** Every row under `folder` the query gives, page by page; throws past MAX_RECORD_LISTING. */
async function allPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += RECORD_PAGE) {
    const { data, error } = await page(from, from + RECORD_PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if ((data ?? []).length < RECORD_PAGE) return out;
    if (out.length >= MAX_RECORD_LISTING) throw new Error(`Esta carpeta tiene más de ${MAX_RECORD_LISTING} archivos; aún no se puede ver aquí.`);
  }
}

/** A folder of the record ('' for its root, else ending in '/'): its direct files and subfolders, folders first. */
export async function listRecordFolder(client: Db, orgId: string, folder: string): Promise<RecordEntry[]> {
  const under = <const C extends string>(columns: C) => {
    const q = client.from('record_files').select(columns).eq('org_id', orgId);
    return folder ? q.like('path', `${folder.replace(/[\\%_]/g, '\\$&')}%`) : q;
  };
  const [rows, binaries] = await Promise.all([
    allPages((from, to) => under('path, size, updated_at').order('path').range(from, to)),
    allPages((from, to) => under('path').is('content', null).order('path').range(from, to)),
  ]);
  const files: RecordRow[] = rows.map((r) => ({ path: r.path, size: Number(r.size), updatedAt: r.updated_at }));
  return groupRecordFolder(folder, files, new Set(binaries.map((b) => b.path)));
}

/** A file of the record's copy: its text, or null for one kept without it (a binary, or over 1 MB). */
export interface RecordFile {
  path: string;
  content: string | null;
  size: number;
  updatedAt: string;
  updatedBy: string | null;
}

/** One file of the record's copy, or null when it isn't there or the person may not read it. */
export async function readRecordFile(client: Db, orgId: string, path: string): Promise<RecordFile | null> {
  const { data: read, error } = await client
    .from('record_files')
    .select('path, content, size, updated_at, updated_by')
    .eq('org_id', orgId)
    .eq('path', path)
    .maybeSingle();
  if (error) throw error;
  const data = rowAs<{ path: string; content: string | null; size: number; updated_at: string; updated_by: string | null }>()(read);
  return data ? { path: data.path, content: data.content, size: Number(data.size), updatedAt: data.updated_at, updatedBy: data.updated_by } : null;
}

/**
 * «Lo que aún no sabe» (agent-memory.md decision 18): the list of the key things the team should know, as the main
 * agent keeps it in the organisation's memory; null when it hasn't made it yet. Read like any file of the record.
 */
export async function keyKnowledge(client: Db, orgId: string): Promise<KeyKnowledge | null> {
  const file = await readRecordFile(client, orgId, KEY_KNOWLEDGE_PATH);
  return file?.content ? parseKeyKnowledge(file.content) : null;
}

/** Which store of the memory: the organisation's (Empresa), or one agent's own. */
export type MemorySource = { orgId: string } | { agentId: string };

/** One version of a memory file: the commit that left it, when, and who signed it. */
export interface MemoryVersion {
  commit: string;
  at: string;
  by: string | null;
}

const memoryRoute = (source: MemorySource) =>
  'orgId' in source ? `/orgs/${encodeURIComponent(source.orgId)}/memory` : `/agents/${encodeURIComponent(source.agentId)}/memory`;

/**
 * An owner's correction of a memory file (`content`), or «Olvidar» (`content` null), made by the engine
 * as one commit on the record, only if the file is still the blob `base` they read (null: no file, to
 * bring back one forgotten). Returns its new blob, null once forgotten. The engine checks the owner.
 */
export async function editMemoryNote(engine: EngineAccess, source: MemorySource, path: string, content: string | null, base: string | null): Promise<{ sha: string | null }> {
  return callEngine(engine, 'POST', `${memoryRoute(source)}/edit`, { path, content, base }, ENGINE_TIMEOUT_MS.slow);
}

/** A memory file's versions, the latest first, from the record's history. */
export async function memoryHistory(engine: EngineAccess, source: MemorySource, path: string): Promise<MemoryVersion[]> {
  const { versions } = await callEngine<{ versions: MemoryVersion[] }>(engine, 'GET', `${memoryRoute(source)}/history?path=${encodeURIComponent(path)}`);
  return versions;
}

/** A memory file as one commit left it; null when that commit forgot it. */
export async function memoryVersion(engine: EngineAccess, source: MemorySource, path: string, commit: string): Promise<string | null> {
  const { content } = await callEngine<{ content: string | null }>(engine, 'GET', `${memoryRoute(source)}/version?path=${encodeURIComponent(path)}&commit=${encodeURIComponent(commit)}`);
  return content;
}

/** How many decisions wait for a person in each of these organisations (none listed: 0), without those held for their next morning. */
export async function countWaiting(client: Db, orgIds: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = Object.fromEntries(orgIds.map((id) => [id, 0]));
  if (orgIds.length === 0) return counts;
  const [{ data, error }, held] = await Promise.all([
    client.from('decisions').select('id, org_id').in('org_id', orgIds).is('answer', null).is('closed_at', null),
    listHeldQuestions(client, orgIds),
  ]);
  if (error) throw error;
  const later = new Set(held.map((h) => h.id));
  for (const r of data ?? []) if (!later.has(r.id)) counts[r.org_id] = (counts[r.org_id] ?? 0) + 1;
  return counts;
}

/** Waiting first; among those, the nearest deadline first, then the newest. */
export function sortInbox(ds: Decision[]): Decision[] {
  return [...ds].sort((a, b) => {
    if (!a.answer !== !b.answer) return a.answer ? 1 : -1;
    if (!a.answer && a.dueOn !== b.dueOn) {
      if (!a.dueOn) return 1;
      if (!b.dueOn) return -1;
      return a.dueOn.localeCompare(b.dueOn);
    }
    return b.createdOn.localeCompare(a.createdOn);
  });
}

export async function getDecision(client: Db, id: string): Promise<Decision | null> {
  const { data, error } = await client.from('decisions').select(DECISION_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? decisionFromRow(rowAs<DecisionRow>()(data)) : null;
}

export interface AnswerInput {
  decisionId: string;
  /** For a decision with options, leave it to `option`: the database works out ok (the pick) or no. */
  answer?: Answer;
  /** The id of the option chosen, for a decision with options. */
  option?: string;
  note?: string;
  /** Only for a rule answered OK. */
  signedText?: string;
}

/** OK or no, one of the options, or `nota` with the words as `note`. The database checks membership and signs with the person's display name. */
export async function answerDecision(client: Db, input: AnswerInput): Promise<Decision> {
  const { data, error } = await client
    .rpc('answer_decision', {
      decision_id: input.decisionId,
      answer: input.answer,
      note: input.note?.trim() || null,
      signed_text: input.signedText?.trim() || null,
      ...(input.option ? { option_id: input.option } : {}),
    })
    .select(DECISION_COLUMNS)
    .single();
  if (error) throw error;
  return decisionFromRow(rowAs<DecisionRow>()(data));
}

/**
 * Tells the engine that a decision was just answered, so its agent goes on once the answer can no longer be taken back
 * instead of at the engine's next round. That round is still behind it: a call that fails only costs the wait.
 */
export async function decisionAnswered(engine: EngineAccess, decisionId: string): Promise<void> {
  await callEngine(engine, 'POST', `/decisions/${decisionId}/answered`);
}

/** Takes back an answer given in the app, in the seconds the database allows it (UNDO_SECONDS). */
export async function unanswerDecision(client: Db, decisionId: string): Promise<Decision> {
  const { data, error } = await client.rpc('unanswer_decision', { decision_id: decisionId }).select(DECISION_COLUMNS).single();
  if (error) throw error;
  return decisionFromRow(rowAs<DecisionRow>()(data));
}

/** «Más tarde»: puts a decision aside for the signed-in person until `until`. */
export async function snoozeDecision(client: Db, decisionId: string, until: Date): Promise<void> {
  const { error } = await client.rpc('snooze_decision', { target_decision: decisionId, until: until.toISOString() });
  if (error) throw error;
}

/** Brings back a decision the person put aside. */
export async function unsnoozeDecision(client: Db, decisionId: string): Promise<void> {
  const { error } = await client.rpc('unsnooze_decision', { target_decision: decisionId });
  if (error) throw error;
}

/** The decisions the person has put aside in this organisation and until when, by id: only those still aside. */
export async function listMySnoozes(client: Db, orgId: string, now = new Date()): Promise<Record<string, string>> {
  const { data, error } = await client
    .from('decision_snoozes')
    .select('decision_id, until')
    .eq('org_id', orgId)
    .gt('until', now.toISOString());
  if (error) throw error;
  return Object.fromEntries(rowsAs<{ decision_id: string; until: string }>()(data).map((r) => [r.decision_id, r.until]));
}

// The OK cards in Decisiones (supabase/migrations/20261126630000_action_cards.sql):
// the actions waiting for this person's approval, as cards beside the decisions.

export interface PendingActionRow {
  id: string;
  thread_id: string;
  agent_id: string | null;
  agent_name: string | null;
  agent_ghost: string | null;
  agent_appearance?: unknown;
  label: string;
  preview: string;
  created_at: string;
}

/** An action waiting for an OK, as a card of the deck: «Aprobar» or «No». Pure. */
export function actionCardFromRow(r: PendingActionRow, orgId: string): Decision {
  return {
    id: r.id,
    orgId,
    recordId: '',
    sourcePath: '',
    area: '',
    kind: ACTION_KIND,
    question: r.label,
    context: r.preview,
    proposedBy: r.agent_name ?? 'agente',
    createdOn: r.created_at.slice(0, 10),
    ruleProposal: null,
    recommendation: 'Aprobar',
    ifYes: null,
    ifNo: null,
    quote: null,
    sources: [],
    dueOn: null,
    options: [],
    recommendedOption: null,
    highStakes: false,
    agent: r.agent_id && r.agent_name ? { id: r.agent_id, name: r.agent_name, ghost: r.agent_ghost ?? 'base', appearance: appearanceFrom(r.agent_appearance) } : null,
    answer: null,
    closedAt: null,
    action: { id: r.id, threadId: r.thread_id },
    origin: { threadId: r.thread_id, before: r.created_at },
  };
}

/** The actions waiting for the signed-in person's OK in this organisation, newest first. */
export async function listPendingActions(client: Db, orgId: string): Promise<Decision[]> {
  const { data, error } = await client.rpc('my_pending_actions', { target_org: orgId });
  if (error) throw error;
  return ((data ?? []) as PendingActionRow[]).map((r) => actionCardFromRow(r, orgId));
}

/** «Más tarde» on an OK card: puts the action aside for the signed-in person until `until`. */
export async function snoozeAction(client: Db, actionId: string, until: Date): Promise<void> {
  const { error } = await client.rpc('snooze_action', { target_action: actionId, until: until.toISOString() });
  if (error) throw error;
}

/** Brings back an OK card the person put aside. */
export async function unsnoozeAction(client: Db, actionId: string): Promise<void> {
  const { error } = await client.rpc('unsnooze_action', { target_action: actionId });
  if (error) throw error;
}

/** The OK cards the person has put aside in this organisation and until when, by action id. */
export async function listMyActionSnoozes(client: Db, orgId: string, now = new Date()): Promise<Record<string, string>> {
  const { data, error } = await client
    .from('action_snoozes')
    .select('action_id, until')
    .eq('org_id', orgId)
    .gt('until', now.toISOString());
  if (error) throw error;
  return Object.fromEntries(rowsAs<{ action_id: string; until: string }>()(data).map((r) => [r.action_id, r.until]));
}

/** How many OKs in a row, without a note correcting them, this agent has for this kind of decision. */
export async function okStreak(client: Db, d: Pick<Decision, 'orgId' | 'proposedBy' | 'kind'>): Promise<number> {
  const { data, error } = await client
    .from('decisions')
    .select('answer, answer_note')
    .eq('org_id', d.orgId)
    .eq('proposed_by', d.proposedBy)
    .eq('kind', d.kind)
    .not('answer', 'is', null)
    .order('answered_at', { ascending: false })
    .limit(AUTONOMY_STREAK);
  if (error) throw error;
  return countStreak(rowsAs<{ answer: Answer; answer_note: string | null }>()(data));
}

/** The streak a kind of decision needs before its agent may propose doing it alone (autonomia-por-tipo.md). */
export const AUTONOMY_STREAK = 10;

export function countStreak(answers: { answer: Answer; answer_note: string | null }[]): number {
  let n = 0;
  for (const a of answers) {
    if (a.answer !== 'ok' || a.answer_note?.trim()) break;
    n++;
  }
  return n;
}

// The way in: profile, then create an organisation or accept an invitation.
// All writes go through security definer functions that check the caller.

interface ProfileRow {
  full_name: string;
  occupation: string | null;
  heard_from: string | null;
  avatar_path?: string | null;
}

const profileFromRow = (r: ProfileRow): Profile => ({ fullName: r.full_name, occupation: r.occupation, heardFrom: r.heard_from, avatarPath: r.avatar_path ?? null });

/** Sets your profile photo (a small JPEG); returns its path. */
export async function setMyAvatar(engine: EngineAccess, photo: Blob): Promise<string> {
  const { avatarPath } = await sendToEngine<{ avatarPath: string }>(engine, 'POST', '/me/avatar', { type: photo.type || 'image/jpeg', data: photo }, ENGINE_TIMEOUT_MS.upload);
  return avatarPath;
}

/** Takes your profile photo away. */
export async function removeMyAvatar(engine: EngineAccess): Promise<void> {
  await callEngine(engine, 'DELETE', '/me/avatar');
}

/**
 * Ghostaff's own WhatsApp number and Instagram account, each when the engine has it on, for the app to
 * offer linking (whatsapp-instagram-channels.md). An engine older than Instagram leaves it out: null.
 */
export async function offeredChannels(engine: EngineAccess): Promise<{ whatsapp: { number: string } | null; instagram: { username: string } | null }> {
  const offered = await callEngine<{ whatsapp?: { number: string } | null; instagram?: { username: string } | null }>(engine, 'GET', '/channels');
  return { whatsapp: offered.whatsapp ?? null, instagram: offered.instagram ?? null };
}

/** Renames a company; only its owner (rename_organization). */
export async function renameOrganization(client: Db, orgId: string, name: string): Promise<void> {
  const { error } = await client.rpc('rename_organization', { target: orgId, new_name: name });
  if (error) throw error;
}

/** Sets a company's logo (a small square JPEG); only its owner. Returns its path. */
export async function setOrganizationLogo(engine: EngineAccess, orgId: string, logo: Blob): Promise<string> {
  const { logoPath } = await sendToEngine<{ logoPath: string }>(engine, 'POST', `/orgs/${orgId}/logo`, { type: logo.type || 'image/jpeg', data: logo }, ENGINE_TIMEOUT_MS.upload);
  return logoPath;
}

/** Takes a company's logo away: its initial again. */
export async function removeOrganizationLogo(engine: EngineAccess, orgId: string): Promise<void> {
  await callEngine(engine, 'DELETE', `/orgs/${orgId}/logo`);
}

/** The photos of an organisation's members who have one, by person. */
export async function memberAvatars(client: Db, orgId: string): Promise<Record<string, string>> {
  const { data, error } = await client.rpc('member_avatars', { target_org: orgId });
  if (error) throw error;
  return Object.fromEntries(((data ?? []) as Array<{ user_id: string; avatar_path: string }>).map((r) => [r.user_id, r.avatar_path]));
}

/** A link to a profile photo for an hour; the bucket lets through whoever shares an organisation with its person. */
export async function avatarUrl(client: Db, path: string): Promise<string> {
  const { data, error } = await client.storage.from('avatars').createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

/** The signed-in person's profile, or null before they have said who they are. */
export async function getMyProfile(client: Db, userId: string): Promise<Profile | null> {
  const { data, error } = await client
    .from('profiles')
    .select('full_name, occupation, heard_from, avatar_path')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data ? profileFromRow(rowAs<ProfileRow>()(data)) : null;
}

export async function saveProfile(client: Db, p: Profile): Promise<Profile> {
  const { data, error } = await client
    .rpc('save_profile', { full_name: p.fullName, occupation: p.occupation, heard_from: p.heardFrom })
    .single();
  if (error) throw error;
  return profileFromRow(rowAs<ProfileRow>()(data));
}

/** Creates the organisation with the caller as its owner. */
export async function createOrganization(client: Db, o: NewOrganization): Promise<Organization> {
  const { data: read, error } = await client
    .rpc('create_organization', {
      name: o.name,
      website: o.website?.trim() || null,
      about: o.about?.trim() || null,
      links: (o.links ?? []).map((l) => l.trim()).filter(Boolean),
    })
    .single();
  if (error) throw error;
  const data = rowAs<Organization>()(read);
  return { id: data.id, slug: data.slug, name: data.name, kind: data.kind };
}

/** Your personal space: created the first time, the same one after that. Secretaría comes hired. */
export async function createPersonalSpace(client: Db): Promise<Organization> {
  const { data: read, error } = await client.rpc('create_personal_space').single();
  if (error) throw error;
  const data = rowAs<Organization>()(read);
  return { id: data.id, slug: data.slug, name: data.name, kind: data.kind };
}

interface MyInvitationRow {
  id: string;
  org_id: string;
  org_name: string;
  role: MembershipRole;
  invited_by_name: string;
  created_at: string;
}

/** Open invitations addressed to the signed-in person's email. */
export async function listMyInvitations(client: Db): Promise<MyInvitation[]> {
  const { data, error } = await client.rpc('my_invitations');
  if (error) throw error;
  return ((data ?? []) as MyInvitationRow[]).map((r) => ({
    id: r.id,
    orgId: r.org_id,
    orgName: r.org_name,
    role: r.role,
    invitedByName: r.invited_by_name,
    createdAt: r.created_at,
  }));
}

export async function acceptInvitation(client: Db, invitationId: string): Promise<Organization> {
  const { data: read, error } = await client.rpc('accept_invitation', { invitation_id: invitationId }).single();
  if (error) throw error;
  const data = rowAs<Organization>()(read);
  return { id: data.id, slug: data.slug, name: data.name, kind: data.kind };
}

interface PendingInvitationRow {
  id: string;
  email: string;
  role: MembershipRole;
  invited_by_name: string;
  created_at: string;
}

/** An organisation's open invitations. Only its owners get rows back. */
export async function listPendingInvitations(client: Db, orgId: string): Promise<PendingInvitation[]> {
  const { data, error } = await client
    .from('invitations')
    .select('id, email, role, invited_by_name, created_at')
    .eq('org_id', orgId)
    .is('accepted_at', null)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return rowsAs<PendingInvitationRow>()(data).map((r) => ({
    id: r.id,
    email: r.email,
    role: r.role,
    invitedByName: r.invited_by_name,
    createdAt: r.created_at,
  }));
}

/** Invites someone by email; `agentLevels` (agent id → level) applies when they accept. */
export async function inviteMember(
  client: Db,
  orgId: string,
  email: string,
  role: MembershipRole = 'member',
  agentLevels: Record<string, AgentLevel> = {},
): Promise<void> {
  const { error } = await client.rpc('invite_member', {
    target_org: orgId,
    invitee_email: email,
    invitee_role: role,
    agent_levels: agentLevels,
  });
  if (error) throw error;
}

export async function revokeInvitation(client: Db, invitationId: string): Promise<void> {
  const { error } = await client.rpc('revoke_invitation', { invitation_id: invitationId });
  if (error) throw error;
}


/** One link per line, or separated by spaces or commas. */
export function splitLinks(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map(normalizeLink)
    .filter(Boolean);
}

// Connections. Reads come from the database like everything else; connecting
// and disconnecting go to the engine (apps/engine), because a key must reach
// the vault without ever touching the database or coming back to the app.

interface ConnectionRow {
  id: string;
  org_id: string;
  kind: Connection['kind'];
  provider: Connection['provider'];
  method: Connection['method'];
  hint: string;
  settings: Connection['settings'] | null;
  status: Connection['status'];
  status_reason?: Connection['statusReason'];
  checked_at: string;
  connected_by_name: string;
  updated_at: string;
  position?: number | null;
  label?: string | null;
  limits?: unknown;
  last_used_at?: string | null;
  agent_id?: string | null;
  for_agents?: boolean;
  credit_usd?: number | string | null;
  credit_renews_at?: string | null;
}

export function connectionFromRow(r: ConnectionRow): Connection {
  return {
    id: r.id,
    orgId: r.org_id,
    kind: r.kind,
    provider: r.provider,
    method: r.method,
    hint: r.hint,
    settings: r.settings ?? {},
    status: r.status,
    statusReason: r.status_reason ?? null,
    checkedAt: r.checked_at,
    connectedByName: r.connected_by_name,
    updatedAt: r.updated_at,
    position: r.position ?? 0,
    label: r.label ?? null,
    limits: limitsFromRow(r.limits),
    lastUsedAt: r.last_used_at ?? null,
    agentId: r.agent_id ?? null,
    forAgents: r.for_agents ?? true,
    credit: r.credit_usd != null && r.credit_renews_at ? { usd: Number(r.credit_usd), renewsAt: r.credit_renews_at } : null,
  };
}

export const CONNECTION_COLUMNS =
  'id, org_id, kind, provider, method, hint, settings, status, status_reason, checked_at, connected_by_name, updated_at, position, label, limits, last_used_at, agent_id, for_agents, credit_usd, credit_renews_at';

/** The accounts someone connected, which are disconnected when they leave (end_membership): none kept for one agent. */
export async function connectionsOfMember(client: Db, orgId: string, userId: string): Promise<Connection[]> {
  const { data, error } = await client
    .from('connections')
    .select(CONNECTION_COLUMNS)
    .eq('org_id', orgId)
    .eq('connected_by', userId)
    .in('kind', ['ai', 'account'])
    .order('position');
  if (error) throw error;
  return rowsAs<ConnectionRow>()(data).map(connectionFromRow);
}

/** The organisation's connections. Every member sees them; only owners change them. */
export async function listConnections(client: Db, orgId: string): Promise<Connection[]> {
  const { data, error } = await client
    .from('connections')
    .select(CONNECTION_COLUMNS)
    .eq('org_id', orgId)
    .order('position')
    .order('created_at');
  if (error) throw error;
  return rowsAs<ConnectionRow>()(data).map(connectionFromRow);
}

/** The organisation's AI accounts in the order the engine tries them. Owners only (`set_ai_order` checks). */
export async function setAiOrder(client: Db, orgId: string, ordered: readonly string[]): Promise<void> {
  const { error } = await client.rpc('set_ai_order', { target_org: orgId, ordered });
  if (error) throw error;
}

/** How the organisation picks its AI accounts (AiPick); every member reads it. */
export async function getAiPick(client: Db, orgId: string): Promise<AiPick> {
  const { data, error } = await client.from('organizations').select('ai_pick').eq('id', orgId).single();
  if (error) throw error;
  return aiPickFrom((data as { ai_pick?: unknown }).ai_pick);
}

/** Sets how the organisation picks its AI accounts. Owners only (`set_ai_pick` checks). */
export async function setAiPick(client: Db, orgId: string, pick: AiPick): Promise<void> {
  const { error } = await client.rpc('set_ai_pick', { target_org: orgId, pick });
  if (error) throw error;
}

/** Whether the agents use an AI account; off, it is only kept. Owners only. */
export async function setAiConnectionForAgents(client: Db, connectionId: string, enabled: boolean): Promise<void> {
  const { error } = await client.rpc('set_ai_connection_for_agents', { target: connectionId, enabled });
  if (error) throw error;
}

/** The monthly credit an Anthropic key carries, or none (null). Owners only. */
export async function setAiCredit(client: Db, connectionId: string, credit: { usd: number; renewsAt: string } | null): Promise<void> {
  const { error } = await client.rpc('set_ai_credit', { target: connectionId, usd: credit?.usd ?? null, renews_at: credit?.renewsAt ?? null });
  if (error) throw error;
}

/** Names an AI account; an empty name goes back to the provider's. Owners only. */
export async function renameAiConnection(client: Db, connectionId: string, label: string): Promise<void> {
  const { error } = await client.rpc('rename_ai_connection', { target: connectionId, new_label: label });
  if (error) throw error;
}

interface AiUsageDayRow {
  connection_id: string;
  agent_id: string | null;
  day: string;
  model: string | null;
  uses: number | string;
  failures: number | string;
  input_tokens: number | string;
  output_tokens: number | string;
  cache_read_tokens: number | string;
  cache_write_tokens: number | string;
  cost_usd: number | string | null;
  last_at: string;
}

/** What each AI account did in the last `days` days (Madrid), per agent, day and model. Members read their own organisation's. */
export async function listAiUsage(client: Db, orgId: string, days = 30, now: Date = new Date()): Promise<AiUsageDay[]> {
  const since = new Date(now.getTime() - (days - 1) * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  const { data, error } = await client.rpc('ai_usage_by_model', { target_org: orgId, since });
  if (error) throw error;
  const n = (v: number | string | null) => (v === null ? 0 : Number(v));
  return ((data ?? []) as AiUsageDayRow[]).map((r) => ({
    connectionId: r.connection_id,
    agentId: r.agent_id,
    day: r.day,
    model: r.model,
    uses: n(r.uses),
    failures: n(r.failures),
    tokens: { input: n(r.input_tokens), output: n(r.output_tokens), cacheRead: n(r.cache_read_tokens), cacheWrite: n(r.cache_write_tokens) },
    costUsd: r.cost_usd === null ? null : Number(r.cost_usd),
    lastAt: r.last_at,
  }));
}

/** How to reach the engine as the signed-in person. */
export interface EngineAccess {
  url: string;
  /**
   * The person's Supabase access token, asked for on every call and never kept: the session can be
   * refreshed where the app hears nothing of it (the share extension does it in the keychain), and a
   * kept token expires while a screen still holds it (2026-12-02, every call a 401 for minutes).
   */
  token(): Promise<string>;
  /** What sends the calls, for an app that watches how they go; the platform's own when missing. */
  fetch?: typeof fetch;
}

/** The engine's refusal, with a code the screen can turn into Spanish. */
export class EngineError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

/**
 * How long a call to the engine may take before it gives up with
 * `EngineError('timeout')`, so a hung connection never spins forever. Most
 * answer at once; an upload carries bytes; some work takes a while (a model
 * writing a guide's step, a provider checking a key, a write to the record);
 * a call that answers once an agent has run (Cloud Run keeps the CPU
 * only while the request is open) gets the engine's own request limit
 * (`--timeout 900`, scripts/deploy-engine.sh).
 */
export const ENGINE_TIMEOUT_MS = { call: 30_000, upload: 120_000, slow: 120_000, importNote: 300_000, agentRun: 900_000 } as const;

async function callEngine<T>(engine: EngineAccess, method: string, path: string, body?: unknown, timeoutMs: number = ENGINE_TIMEOUT_MS.call): Promise<T> {
  return sendToEngine(engine, method, path, body ? { type: 'application/json', data: JSON.stringify(body) } : undefined, timeoutMs);
}

/** A call to the engine with a body already encoded (JSON, or raw bytes such as a voice note). */
async function sendToEngine<T>(
  engine: EngineAccess,
  method: string,
  path: string,
  body?: { /** None for a form, which names its own boundary. */ type?: string; data: BodyInit; headers?: Record<string, string> },
  timeoutMs: number = ENGINE_TIMEOUT_MS.call,
): Promise<T> {
  if (!engine.url) throw new EngineError('not_configured', 0, 'engine URL not configured');
  const token = await engine.token();
  // One clock for the answer and its body: a body can stop arriving after the headers.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  const timedOut = () => new EngineError('timeout', 0, `engine did not answer ${method} ${path} within ${timeoutMs} ms`);
  try {
    let res: Response;
    try {
      res = await (engine.fetch ?? fetch)(`${engine.url.replace(/\/$/, '')}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body?.type ? { 'Content-Type': body.type } : {}), ...body?.headers },
        body: body?.data,
        signal: abort.signal,
      });
    } catch (e) {
      if (abort.signal.aborted) throw timedOut();
      throw new EngineError('unreachable', 0, e instanceof Error ? e.message : String(e));
    }
    const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string } & T;
    if (abort.signal.aborted) throw timedOut();
    if (!res.ok) throw new EngineError(json.error ?? 'failed', res.status, json.message ?? `engine answered ${res.status}`);
    return json;
  } finally {
    clearTimeout(timer);
  }
}

/** Checks the key or project with the provider, stores it in the vault and returns the connection. */
export async function connectAi(engine: EngineAccess, input: ConnectAiInput): Promise<Connection> {
  const { connection } = await callEngine<{ connection: ConnectionRow }>(engine, 'POST', '/connections/ai', input, ENGINE_TIMEOUT_MS.slow);
  return connectionFromRow(connection);
}

// Mailboxes (docs/plans/ongoing/mail-from-direccion.md): the engine finds the server, checks the password
// with it and keeps the password in the vault; the app reads the mailboxes as connections like any other.

/** Where an address's IMAP server is, so the form only asks for it when nobody knows. Owners only. */
export async function findMailServer(engine: EngineAccess, orgId: string, address: string): Promise<MailServerLookup> {
  const q = new URLSearchParams({ org: orgId, address });
  return callEngine<MailServerLookup>(engine, 'GET', `/connections/mailboxes/server?${q}`, undefined, ENGINE_TIMEOUT_MS.slow);
}

/** Checks the address and password with the mail server, then stores the mailbox. Refusals carry the provider's words. */
export async function connectMailbox(engine: EngineAccess, input: ConnectMailboxInput): Promise<{ id: string; address: string }> {
  return callEngine(engine, 'POST', '/connections/mailboxes', input, ENGINE_TIMEOUT_MS.slow);
}

/** Removes one mailbox and its password. */
export async function disconnectMailbox(engine: EngineAccess, orgId: string, mailboxId: string): Promise<void> {
  await callEngine(engine, 'DELETE', `/connections/mailboxes/${encodeURIComponent(mailboxId)}?org=${encodeURIComponent(orgId)}`);
}

// Banks (docs/plans/ongoing/personal-finance.md): read over PSD2 through Enable Banking, owners of an organisation in
// the `banco` preview only. The bank's sign-in comes back through the engine to `returnTo` with
// `?connected=banco&state=…&code=…` (or `&result=denied|failed`), which `finishBankConnect` turns into the connection.
// The app reads the banks as connections like any other (`provider` `banco`, `hint` the bank's name).

/** The names of the banks that may be connected, for the picker. */
export async function listBanks(engine: EngineAccess, orgId: string): Promise<string[]> {
  const { banks } = await callEngine<{ banks: string[] }>(engine, 'GET', `/connections/banks/list?org=${encodeURIComponent(orgId)}`, undefined, ENGINE_TIMEOUT_MS.slow);
  return banks;
}

/** The bank's sign-in page, for the bank picked by its name in `listBanks`. */
export async function startBankConnect(engine: EngineAccess, input: { orgId: string; bank: string; returnTo: string }): Promise<{ url: string }> {
  return callEngine(engine, 'POST', '/connections/banks/start', input, ENGINE_TIMEOUT_MS.slow);
}

/** Finishes a bank's connect as the person who started it. */
export async function finishBankConnect(engine: EngineAccess, input: { state: string; code: string }): Promise<AccountConnectResult> {
  const { result } = await callEngine<{ result: AccountConnectResult }>(engine, 'POST', '/connections/banks/finish', input, ENGINE_TIMEOUT_MS.slow);
  return result;
}

/** Removes one bank: its session at Enable Banking ended, its secret and its connection gone. */
export async function disconnectBank(engine: EngineAccess, orgId: string, bankId: string): Promise<void> {
  await callEngine(engine, 'DELETE', `/connections/banks/${encodeURIComponent(bankId)}?org=${encodeURIComponent(orgId)}`);
}

// Providers read from the mails they send to a connected mailbox (personal-finance.md): MyInvestor. Owners of an
// organisation in the card's preview only. The engine keeps the mailbox with the most mail from the provider's sender
// (`no_mail`, 409, when none has any); the app reads it as a connection like any other (`settings.mailboxId`).

/** Connects a provider read from its mails: the mailbox it is read from is the engine's pick. */
export async function connectMailSource(engine: EngineAccess, input: { orgId: string; provider: AccountProvider }): Promise<{ id: string; mailboxId: string }> {
  return callEngine(engine, 'POST', `/connections/mail-sources/${encodeURIComponent(input.provider)}`, { orgId: input.orgId }, ENGINE_TIMEOUT_MS.slow);
}

/** Removes a provider read from its mails; the mailbox stays connected. */
export async function disconnectMailSource(engine: EngineAccess, orgId: string, provider: AccountProvider): Promise<void> {
  await callEngine(engine, 'DELETE', `/connections/mail-sources/${encodeURIComponent(provider)}?org=${encodeURIComponent(orgId)}`);
}

// Brokers signed in with the person's own login (personal-finance.md): Trade Republic. Owners of an organisation in
// the card's preview only. The phone and the PIN go to the engine once and live in its vault; the broker then asks
// the person to approve the access in its own app, and `confirmLogin` says whether they did. Later sign-ins
// (`reloginLogin`) use what the engine keeps, so the person only approves again. The app reads the broker as a
// connection like any other (`provider` the broker, `method` `login`).

/** Starts a broker's sign-in with the person's phone and PIN; the broker then asks them to approve it in its app. */
export async function connectLogin(
  engine: EngineAccess,
  input: { orgId: string; provider: AccountProvider; phone: string; pin: string },
): Promise<{ pendingId: string }> {
  const { orgId, provider, phone, pin } = input;
  const { pendingId } = await callEngine<{ pendingId: string }>(engine, 'POST', `/connections/logins/${encodeURIComponent(provider)}`, { orgId, phone, pin }, ENGINE_TIMEOUT_MS.slow);
  return { pendingId };
}

/** Whether the person approved the pending sign-in in the broker's app; only who started it may ask (`not_yours`). */
export async function confirmLogin(engine: EngineAccess, input: { orgId: string; provider: AccountProvider; pendingId: string }): Promise<LoginConfirmResult> {
  const { orgId, provider, pendingId } = input;
  const { result } = await callEngine<{ result: LoginConfirmResult }>(engine, 'POST', `/connections/logins/${encodeURIComponent(provider)}/confirm`, { orgId, pendingId }, ENGINE_TIMEOUT_MS.slow);
  return result;
}

/** Signs in at the broker again with the phone and PIN the engine keeps: the person only approves it. */
export async function reloginLogin(engine: EngineAccess, input: { orgId: string; provider: AccountProvider }): Promise<{ pendingId: string }> {
  const { pendingId } = await callEngine<{ pendingId: string }>(engine, 'POST', `/connections/logins/${encodeURIComponent(input.provider)}/relogin`, { orgId: input.orgId }, ENGINE_TIMEOUT_MS.slow);
  return { pendingId };
}

/** Removes a broker: its login gone from the vault and its connection with it. */
export async function disconnectLogin(engine: EngineAccess, orgId: string, provider: AccountProvider): Promise<void> {
  await callEngine(engine, 'DELETE', `/connections/logins/${encodeURIComponent(provider)}?org=${encodeURIComponent(orgId)}`);
}

/**
 * Asks the engine to read a Claude subscription's limits when nobody knows them yet: a tiny call on it, at most
 * every few minutes. `read` says whether it got them; the connection's row carries them after.
 */
export async function readClaudeLimits(engine: EngineAccess, orgId: string, connectionId: string): Promise<{ read: boolean }> {
  return callEngine<{ read: boolean }>(engine, 'POST', `/connections/ai/${encodeURIComponent(connectionId)}/limits`, { orgId }, ENGINE_TIMEOUT_MS.slow);
}

/** Removes one AI account and deletes its key or token from the vault. */
export async function disconnectAi(engine: EngineAccess, orgId: string, connectionId: string): Promise<void> {
  await callEngine(engine, 'DELETE', `/connections/ai/${encodeURIComponent(connectionId)}?org=${encodeURIComponent(orgId)}`);
}

// The organisation's keys (docs/plans/ongoing/secrets-from-the-app.md). Members read their rows from
// the database; storing, replacing, approving and removing go to the engine, because the value must
// reach the vault without ever touching the database or coming back to the app.

interface OrgSecretRow {
  id: string;
  org_id: string;
  name: string;
  label: string;
  maker: string | null;
  stored_by_name: string | null;
  stored_at: string | null;
  last_used_at: string | null;
  status: OrgSecret['status'];
  pending_by_name: string | null;
  pending_at: string | null;
}

export const ORG_SECRET_COLUMNS = 'id, org_id, name, label, maker, stored_by_name, stored_at, last_used_at, status, pending_by_name, pending_at';

export function orgSecretFromRow(r: OrgSecretRow): OrgSecret {
  return {
    id: r.id,
    orgId: r.org_id,
    name: r.name,
    label: r.label,
    maker: r.maker,
    storedByName: r.stored_by_name,
    storedAt: r.stored_at,
    lastUsedAt: r.last_used_at,
    status: r.status,
    pendingByName: r.pending_by_name,
    pendingAt: r.pending_at,
  };
}

/** The organisation's keys, without their values. Every member reads them. */
export async function listOrgSecrets(client: Db, orgId: string): Promise<OrgSecret[]> {
  const { data, error } = await client.from('org_secrets').select(ORG_SECRET_COLUMNS).eq('org_id', orgId).order('label');
  if (error) throw error;
  return rowsAs<OrgSecretRow>()(data).map(orgSecretFromRow);
}

/**
 * Stores a new key: an owner's works from the next run; a member's waits for an owner's approval. `name` is
 * the one an agent already asks for, when there is one; else the engine makes it from the label.
 */
export async function storeOrgSecret(
  engine: EngineAccess,
  input: { orgId: string; label: string; value: string; name?: string; maker?: string | null },
): Promise<OrgSecret> {
  const { orgId, ...body } = input;
  const { secret } = await callEngine<{ secret: OrgSecretRow }>(engine, 'POST', `/orgs/${encodeURIComponent(orgId)}/secrets`, body);
  return orgSecretFromRow(secret);
}

/** A new value for a stored key: an owner's replaces it at once; a member's waits for an owner. */
export async function replaceOrgSecret(engine: EngineAccess, orgId: string, name: string, value: string): Promise<OrgSecret> {
  const { secret } = await callEngine<{ secret: OrgSecretRow }>(engine, 'POST', `/orgs/${encodeURIComponent(orgId)}/secrets/${encodeURIComponent(name)}`, { value });
  return orgSecretFromRow(secret);
}

/** An owner lets a member's value be used, or turns it down. Owners only. */
export async function decideOrgSecret(engine: EngineAccess, orgId: string, name: string, decision: 'approve' | 'reject'): Promise<void> {
  await callEngine(engine, 'POST', `/orgs/${encodeURIComponent(orgId)}/secrets/${encodeURIComponent(name)}/${decision}`);
}

/** Removes a key: its value leaves the vault and its row goes. Owners only. */
export async function removeOrgSecret(engine: EngineAccess, orgId: string, name: string): Promise<void> {
  await callEngine(engine, 'DELETE', `/orgs/${encodeURIComponent(orgId)}/secrets/${encodeURIComponent(name)}`);
}

/** A Claude subscription being connected: the code goes in, or the person gives up. */
export interface ClaudeSignIn {
  /** The code Anthropic showed after signing in. */
  sendCode(code: string): void;
  /** Back in the app while it waits for the code: picks the sign-in up again on a new socket. */
  reconnect(): void;
  cancel(): void;
}

/**
 * Connects the organisation's Claude subscription through Claude Code's own
 * sign-in, which the engine runs (apps/engine/src/claudeSession.ts). The
 * person's token goes in a socket's first message, never in the URL. `onEvent`
 * hears the sign-in link, that the code is being checked, then the connection
 * or a refusal code; after either it is over.
 *
 * The person leaves the app to sign in at Anthropic, and the phone may drop the
 * socket meanwhile. While it waits for the code that is not an error: the code
 * (or `reconnect`, when the app comes back) opens a new socket that resumes the
 * sign-in by the id the engine gave with the link.
 */
export function connectClaudeSubscription(
  engine: EngineAccess,
  orgId: string,
  onEvent: (e: ClaudeSessionEvent) => void,
  opts: { WebSocket?: typeof WebSocket } = {},
): ClaudeSignIn {
  let over = false;
  let ws: WebSocket | null = null;
  /** The socket the engine is listening on: after the link, or after `resumed`. */
  let attached = false;
  let id: string | null = null;
  let awaitingCode = false;
  let pendingCode: string | null = null;
  const end = (e: ClaudeSessionEvent) => {
    if (over) return;
    over = true;
    const last = ws;
    ws = null;
    last?.close();
    onEvent(e);
  };
  if (!engine.url) {
    queueMicrotask(() => end({ type: 'error', code: 'not_configured' }));
    return { sendCode() {}, reconnect() {}, cancel() {} };
  }
  const Socket = opts.WebSocket ?? WebSocket;
  const url = `${engine.url.replace(/\/$/, '').replace(/^http/, 'ws')}/connections/ai/claude/session`;

  const sendCodeNow = (socket: WebSocket, code: string) => socket.send(JSON.stringify({ type: 'code', code: code.trim() }));

  const open = (first: () => Record<string, unknown>) => {
    const me = new Socket(url);
    ws = me;
    attached = false;
    // The token is asked for as each socket opens: the person may have been at Anthropic long enough for the last one to expire.
    me.onopen = () => {
      engine.token().then(
        (token) => {
          if (me === ws) me.send(JSON.stringify({ ...first(), token }));
        },
        () => {
          if (me === ws) end({ type: 'error', code: 'unauthorized' });
        },
      );
    };
    me.onmessage = (m) => {
      if (me !== ws) return;
      let e: { type?: string; url?: string; id?: string; code?: string; connection?: ConnectionRow };
      try {
        e = JSON.parse(String(m.data));
      } catch {
        return;
      }
      if (e.type === 'url' && typeof e.url === 'string') {
        id = typeof e.id === 'string' ? e.id : null;
        awaitingCode = true;
        attached = true;
        onEvent({ type: 'url', url: e.url });
      } else if (e.type === 'resumed') {
        attached = true;
        if (pendingCode !== null) {
          sendCodeNow(me, pendingCode);
          pendingCode = null;
        }
      } else if (e.type === 'working') {
        awaitingCode = false;
        onEvent({ type: 'working' });
      } else if (e.type === 'done' && e.connection) end({ type: 'done', connection: connectionFromRow(e.connection) });
      else if (e.type === 'error') end({ type: 'error', code: typeof e.code === 'string' ? e.code : 'failed' });
    };
    const dropped = () => {
      if (me !== ws) return;
      ws = null;
      attached = false;
      // Waiting for the code with nothing to send: quietly; the next code or return to the app resumes.
      if (awaitingCode && id && pendingCode === null) return;
      end({ type: 'error', code: 'unreachable' });
    };
    me.onerror = dropped;
    me.onclose = dropped;
  };

  const resume = () => {
    const resumeId = id;
    open(() => ({ type: 'resume', orgId, id: resumeId }));
  };

  open(() => ({ type: 'start', orgId }));

  return {
    sendCode(code) {
      if (over) return;
      if (ws && attached && ws.readyState === Socket.OPEN) return sendCodeNow(ws, code);
      pendingCode = code;
      if (ws && ws.readyState !== Socket.OPEN && ws.readyState !== Socket.CONNECTING) {
        const dead = ws;
        ws = null;
        dead.close();
      }
      if (!ws && awaitingCode && id) resume();
    },
    reconnect() {
      if (over || !awaitingCode || !id) return;
      if (ws && (ws.readyState === Socket.OPEN || ws.readyState === Socket.CONNECTING)) return;
      ws = null;
      resume();
    },
    cancel() {
      over = true;
      const last = ws;
      ws = null;
      last?.close();
    },
  };
}

/**
 * Starts connecting an outside account by signing in there. Returns the
 * provider's sign-in page. The engine sends the person back to `returnTo` with
 * `?connected=<provider>&state=…&code=…`, which `finishAccountConnect` turns
 * into the connection; or with `&result=<AccountConnectResult>` when it ended
 * there (they said no).
 */
export async function startAccountConnect(
  engine: EngineAccess,
  input: { orgId: string; provider: AccountProvider; returnTo: string },
): Promise<{ url: string }> {
  return callEngine(engine, 'POST', `/connections/accounts/${input.provider}/start`, { orgId: input.orgId, returnTo: input.returnTo });
}

/**
 * Finishes a connect as the person who started it: the engine refuses anyone
 * else, so a stranger lured into signing in gives nothing away.
 */
export async function finishAccountConnect(
  engine: EngineAccess,
  input: { provider: AccountProvider; state: string; code: string },
): Promise<AccountConnectResult> {
  const { result } = await callEngine<{ result: AccountConnectResult }>(engine, 'POST', `/connections/accounts/${input.provider}/finish`, {
    state: input.state,
    code: input.code,
  });
  return result;
}

/** Removes the account connection, revokes our access with the provider and deletes the token. */
export async function disconnectAccount(engine: EngineAccess, orgId: string, provider: AccountProvider): Promise<void> {
  await callEngine(engine, 'DELETE', `/connections/accounts/${provider}?org=${encodeURIComponent(orgId)}`);
}

/**
 * An owner's answer to an action an agent proposed (a card in its message):
 * approving runs it with the organisation's connected account; the card then
 * shows how it went. Anyone but an owner is refused. `edits`, on approving:
 * the person's changes to its editable text, by field («Editar»).
 */
export async function decideAction(
  engine: EngineAccess,
  actionId: string,
  decision: 'approve' | 'reject',
  edits?: Record<string, string>,
): Promise<{ status: string; result?: string }> {
  const body = decision === 'approve' && edits && Object.keys(edits).length ? { edits } : undefined;
  return callEngine(engine, 'POST', `/actions/${encodeURIComponent(actionId)}/${decision}`, body, ENGINE_TIMEOUT_MS.agentRun);
}

/**
 * «Deshacer» on a done settings card (docs/decisions/agent-settings.md): puts back what was there
 * before, as whoever decided such a change. Refused with `changed_since` when someone has changed it
 * since; `failed` with the reason when the change back did not go through.
 */
export async function undoSettingChange(engine: EngineAccess, actionId: string): Promise<{ status: 'undone' | 'failed'; result: string }> {
  return callEngine(engine, 'POST', `/actions/${encodeURIComponent(actionId)}/undo`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

/**
 * Lets the agent go on once the account it asked for is there (docs/plans/
 * ongoing/connector-in-chat.md). The engine checks it really is, and goes on
 * once whoever asks; a second call is refused with `already_done`.
 */
export async function resumeAfterAccount(engine: EngineAccess, threadId: string, askId: string): Promise<{ resumed: boolean }> {
  return callEngine(engine, 'POST', `/threads/${encodeURIComponent(threadId)}/resume`, { askId }, ENGINE_TIMEOUT_MS.agentRun);
}

// Guides (docs/plans/ongoing/guided-access.md): the guide's screen reads one, asks
// for each step and checks what the person typed; an owner decides a member's grant.

/** The guide as its screen reads it, with the step it stopped at. */
export async function getGuide(engine: EngineAccess, guideId: string): Promise<GuideView> {
  return callEngine(engine, 'GET', `/guides/${encodeURIComponent(guideId)}`);
}

/**
 * The next step, written by the guide's model: after an answer, a photo of the
 * person's screen, or nothing (the first step, and the closing one after a
 * passed check). Never a secret: those travel only in `checkGuide`.
 */
export async function guideStep(
  engine: EngineAccess,
  guideId: string,
  input: { answer?: GuideAnswer; photo?: GuidePhoto } = {},
): Promise<{ step: GuideStep; status: GuideStatus }> {
  const body: { answer?: GuideAnswer; photo?: GuidePhoto } = {};
  if (input.answer) body.answer = input.answer;
  if (input.photo) body.photo = input.photo;
  return callEngine(engine, 'POST', `/guides/${encodeURIComponent(guideId)}/step`, body, ENGINE_TIMEOUT_MS.slow);
}

/** Ghostaff tries the access with what the person typed; once it works, the secret is in the vault. */
export async function checkGuide(engine: EngineAccess, guideId: string, values: GuideCheckValues): Promise<GuideCheckOutcome> {
  return callEngine(engine, 'POST', `/guides/${encodeURIComponent(guideId)}/check`, { values }, ENGINE_TIMEOUT_MS.slow);
}

/**
 * An owner lets the agent use what a member granted. Answers once the agent has
 * gone on in the guide's conversation; `resumed` is false when it couldn't yet
 * (the chat lets it go on when it next sees the guide done).
 */
export async function approveGuide(engine: EngineAccess, guideId: string): Promise<{ status: 'done'; resumed: boolean }> {
  return callEngine(engine, 'POST', `/guides/${encodeURIComponent(guideId)}/approve`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

/** The organisation's member guides waiting for an owner's approval, oldest first. Owners only. */
export async function pendingGuides(engine: EngineAccess, orgId: string): Promise<PendingGuide[]> {
  const out = await callEngine<{ guides: PendingGuide[] }>(engine, 'GET', `/orgs/${encodeURIComponent(orgId)}/guides/pending`);
  return out.guides;
}

/** An owner turns down what a member granted; the secret leaves the vault. */
export async function rejectGuide(engine: EngineAccess, guideId: string): Promise<{ status: 'rejected' }> {
  return callEngine(engine, 'POST', `/guides/${encodeURIComponent(guideId)}/reject`);
}

/** What an owner reads before removing an agent's access: how to remove its user in the app's own tool. `undo` is null when the guide never wrote it. */
export async function getGuidedAccessUndo(engine: EngineAccess, accessId: string): Promise<{ app: string; undo: string | null }> {
  return callEngine(engine, 'GET', `/connections/guided/${encodeURIComponent(accessId)}`);
}

/** An owner removes an agent's access: the credential leaves the vault and the connection goes. */
export async function removeGuidedAccess(engine: EngineAccess, accessId: string): Promise<void> {
  await callEngine(engine, 'DELETE', `/connections/guided/${encodeURIComponent(accessId)}`);
}

/** Lets the agent go on once its guide is done; once, whoever asks (`already_done` after). */
export async function resumeAfterGuide(engine: EngineAccess, threadId: string, guideId: string): Promise<{ resumed: boolean }> {
  return callEngine(engine, 'POST', `/threads/${encodeURIComponent(threadId)}/resume`, { guideId }, ENGINE_TIMEOUT_MS.agentRun);
}

/**
 * A voice note to an agent (docs/plans/ongoing/voice.md): the engine stores the
 * audio, writes it in the person's own chat with the agent (opening the chat if
 * needed) and returns the message, still to be transcribed.
 */
/** A recorded voice note, and the agents tagged before recording it (general-chat.md, decision 6). */
export interface OutgoingNote {
  audio: Blob;
  mimeType: string;
  durationMs: number | null;
  /** Agent ids: the note goes out with «@Name» before it, and they answer it. */
  mentions?: string[];
  /** How loud it was, 0 to 1 (chat-like-whatsapp.md); the bubble draws it. */
  waveform?: number[];
  /** The message of the same chat it replies to. */
  quote?: string | null;
  /** The message's id, a uuid made here: sent again with the same one, it is stored once. */
  id?: string;
  /** Whose it is, by their account: refused (`other_account`) when somebody else is signed in by the time it goes. */
  sender?: string;
}

function noteQuery(note: OutgoingNote): string {
  const q = new URLSearchParams();
  if (note.durationMs !== null) q.set('durationMs', String(Math.round(note.durationMs)));
  for (const id of note.mentions ?? []) q.append('mention', id);
  if (note.waveform?.length) q.set('waveform', waveformToDigits(note.waveform));
  if (note.quote) q.set('quote', note.quote);
  if (note.id) q.set('id', note.id);
  if (note.sender) q.set('sender', note.sender);
  const s = q.toString();
  return s ? `?${s}` : '';
}

async function postNote(engine: EngineAccess, path: string, note: OutgoingNote): Promise<ChatMessage> {
  const { message } = await sendToEngine<{ message: ChatMessage }>(engine, 'POST', `${path}${noteQuery(note)}`, { type: note.mimeType, data: note.audio }, ENGINE_TIMEOUT_MS.upload);
  return message;
}

/** A note spoken on a card, as text for its note box (the engine's dictation.ts); '' when nobody spoke. */
export async function dictateNote(engine: EngineAccess, orgId: string, audio: Blob, mimeType: string): Promise<string> {
  const { text } = await sendToEngine<{ text: string }>(engine, 'POST', `/orgs/${encodeURIComponent(orgId)}/dictation`, { type: mimeType, data: audio }, ENGINE_TIMEOUT_MS.upload);
  return text;
}

export async function sendVoiceNote(engine: EngineAccess, agentId: string, note: OutgoingNote): Promise<ChatMessage> {
  return postNote(engine, `/agents/${encodeURIComponent(agentId)}/voice-notes`, note);
}

/** A file to send in a chat: its bytes, type and name, with what goes with it (chat-like-whatsapp.md, phase 3). */
export interface OutgoingFile {
  data: Blob;
  mediaType: string;
  name: string;
  /** The words with it (the box's text). */
  caption?: string;
  /** The message of the same chat it replies to. */
  quote?: string | null;
  /** A photo's size in pixels, for its bubble's shape before it loads. */
  width?: number;
  height?: number;
  /**
   * The message's id, a uuid made here: sent again with the same one, it is stored once, and the agent's reply is
   * asked for apart (askAgent), as for words.
   */
  id: string;
  /** Whose it is, by their account: refused (`other_account`) when somebody else is signed in by the time it goes. */
  sender?: string;
}

/** Sends a file to a chat by its id. */
export async function sendFileToThread(engine: EngineAccess, threadId: string, file: OutgoingFile): Promise<ChatMessage> {
  return postFile(engine, `/threads/${encodeURIComponent(threadId)}/files`, file);
}

/** The same to an agent, opening its chat if nobody has written there yet. */
export async function sendFileToAgent(engine: EngineAccess, agentId: string, file: OutgoingFile): Promise<ChatMessage> {
  return postFile(engine, `/agents/${encodeURIComponent(agentId)}/files`, file);
}

async function postFile(engine: EngineAccess, path: string, file: OutgoingFile): Promise<ChatMessage> {
  const q = new URLSearchParams({ id: file.id });
  if (file.sender) q.set('sender', file.sender);
  if (file.quote) q.set('quote', file.quote);
  if (file.width && file.height) {
    q.set('width', String(Math.round(file.width)));
    q.set('height', String(Math.round(file.height)));
  }
  const { message } = await sendToEngine<{ message: ChatMessage }>(engine, 'POST', `${path}?${q}`, {
    type: file.mediaType,
    data: file.data,
    headers: { 'X-File-Name': encodeURIComponent(file.name), ...(file.caption ? { 'X-Caption': encodeURIComponent(file.caption) } : {}) },
  }, ENGINE_TIMEOUT_MS.upload);
  return message;
}

/** A short-lived link to open a file of a chat; the bucket's policy lets through only people who may read it. */
export async function fileUrl(client: Db, path: string, download?: string): Promise<string> {
  const { data, error } = await client.storage.from('documents').createSignedUrl(path, 3600, download ? { download } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

/** A file as Archivos lists it. */
export interface ChatFile {
  messageId: string;
  threadId: string;
  threadTitle: string;
  threadKind: 'agent' | 'general' | 'draft';
  authorName: string;
  createdAt: string;
  part: DocumentPart;
}

/** The files of the chats the person may read, newest first; one chat's with `threadId`. */
export async function listFiles(client: Db, orgId: string, threadId?: string): Promise<ChatFile[]> {
  const { data, error } = await client.rpc('list_files', { target_org: orgId, target_thread: threadId ?? null });
  if (error) throw error;
  return ((data ?? []) as Array<{ message_id: string; thread_id: string; thread_title: string; thread_kind: 'agent' | 'general' | 'draft'; author_name: string; created_at: string; part: DocumentPart }>).map((r) => ({
    messageId: r.message_id,
    threadId: r.thread_id,
    threadTitle: r.thread_title,
    threadKind: r.thread_kind,
    authorName: r.author_name,
    createdAt: r.created_at,
    part: r.part,
  }));
}

/** A link's preview: title, description, site and image (chat-like-whatsapp.md, phase 4). */
export interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  site: string;
  image: string | null;
}

/** A card that can carry videos and pictures (media.ts): a decision, or a tray's item. */
export interface MediaCard {
  kind: 'decision' | 'tray-item';
  id: string;
}

/** The links that open a card's files for the next hour, by the file's address; the engine signs them. */
export async function cardMediaLinks(engine: EngineAccess, card: MediaCard): Promise<Record<string, string>> {
  const { links } = await callEngine<{ links: { url: string; link: string }[] }>(engine, 'GET', `/cards/${card.kind}/${encodeURIComponent(card.id)}/media`);
  return Object.fromEntries(links.map((l) => [l.url, l.link]));
}

export async function linkPreview(engine: EngineAccess, url: string): Promise<LinkPreview> {
  return callEngine<LinkPreview>(engine, 'GET', `/link-preview?url=${encodeURIComponent(url)}`);
}

/** Sends the app's own errors to the engine's log (errorLog.ts in the app). */
export async function reportAppErrors(engine: EngineAccess, source: AppErrorSource, errors: AppError[]): Promise<void> {
  await callEngine(engine, 'POST', '/app-errors', { source, errors });
}

/** Who is typing or recording in a chat right now, as the header says it. */
export interface Typing {
  userId: string;
  name: string;
  kind: 'typing' | 'recording';
}

/**
 * Joins a chat's typing channel (a private Realtime broadcast, nothing
 * stored): `onChange` hears who else is typing or recording, each forgotten 4
 * s after their last word; `say` tells the others what you are doing.
 */
export function joinTyping(
  client: Db,
  threadId: string,
  me: { userId: string; name: string },
  onChange: (others: Typing[]) => void,
  onTrouble?: (kind: RealtimeTrouble) => void,
): { say: (kind: Typing['kind']) => void; leave: () => void } {
  const heard = new Map<string, Typing & { at: number }>();
  const emit = () => onChange([...heard.values()].map(({ at: _at, ...t }) => t));
  const channel = keepSubscribed(
    client,
    `typing:${threadId}`,
    [
      {
        type: 'broadcast',
        event: 'typing',
        on: ({ payload }) => {
          const t = payload as Partial<Typing>;
          if (!t.userId || t.userId === me.userId || (t.kind !== 'typing' && t.kind !== 'recording')) return;
          heard.set(t.userId, { userId: t.userId, name: String(t.name ?? ''), kind: t.kind, at: Date.now() });
          emit();
        },
      },
    ],
    { params: { config: { private: true, broadcast: { self: false } } }, onTrouble },
  );
  const sweep = setInterval(() => {
    let gone = false;
    for (const [id, t] of heard) if (Date.now() - t.at > 4000) gone = heard.delete(id) || gone;
    if (gone) emit();
  }, 1000);
  return {
    say: (kind) => void channel.current().send({ type: 'broadcast', event: 'typing', payload: { userId: me.userId, name: me.name, kind } }),
    leave: () => {
      clearInterval(sweep);
      channel.stop();
    },
  };
}

/** A voice note in a chat by its id: General, the people's chat (general-chat.md). */
export async function sendVoiceNoteToThread(engine: EngineAccess, threadId: string, note: OutgoingNote): Promise<ChatMessage> {
  return postNote(engine, `/threads/${encodeURIComponent(threadId)}/voice-notes`, note);
}

/**
 * Brings one voice note of an imported chat into General (chat-import.md), owners only: answers once it is
 * transcribed. Safe to repeat: it takes up wherever it stopped.
 */
export async function importVoiceNote(engine: EngineAccess, orgId: string, note: ImportPlan['voices'][number], audio: Blob): Promise<void> {
  const form = new FormData();
  form.set('key', note.key);
  form.set('at', note.at);
  form.set('author', note.author ?? '');
  form.set('name', note.name);
  if (note.forwarded) form.set('forwarded', note.forwarded);
  form.set('durationMs', String(note.durationMs));
  form.set('audio', audio, 'note.ogg');
  await sendToEngine(engine, 'POST', `/orgs/${encodeURIComponent(orgId)}/imported-notes`, { data: form }, ENGINE_TIMEOUT_MS.importNote);
}

/**
 * Transcribes a voice note the person sent, then lets the agent answer. Answers
 * once both are done; the transcript and the reply arrive in the chat live.
 * Also the retry after a failed transcription.
 */
export async function transcribeVoiceNote(engine: EngineAccess, messageId: string): Promise<void> {
  await callEngine(engine, 'POST', `/voice-notes/${encodeURIComponent(messageId)}/transcribe`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

/** A short-lived link to play a voice note; the bucket's policy lets through only people who may read its thread. */
export async function voiceNoteUrl(client: Db, path: string): Promise<string> {
  const { data, error } = await client.storage.from('voice-notes').createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

/**
 * The organisation's own Google Cloud account, which a customer grants roles
 * to on their project, or with `agentId` that agent's own (one set to `own`); the engine
 * creates it the first time. Owners only.
 */
export async function getCloudAccount(engine: EngineAccess, orgId: string, agentId?: string): Promise<{ email: string }> {
  return callEngine(engine, 'POST', '/cloud-account', agentId ? { orgId, agentId } : { orgId }, ENGINE_TIMEOUT_MS.slow);
}

/** The project the runs' queries are launched in, and what the agents need in Google Cloud, as this person may see it. */
export async function getGoogleCloud(client: Db, orgId: string): Promise<{ project: string | null; resources: GoogleResource[] }> {
  const [settings, rows] = await Promise.all([
    client.from('google_settings').select('project').eq('org_id', orgId).maybeSingle(),
    client.from('google_resources').select('id, agent_id, resource, needs, why, access, checked_at').eq('org_id', orgId).order('resource').limit(500),
  ]);
  if (settings.error) throw settings.error;
  if (rows.error) throw rows.error;
  return {
    project: settings.data?.project ?? null,
    resources: rows.data.map((r) => ({
      id: r.id,
      agentId: r.agent_id,
      resource: r.resource,
      needs: r.needs as GoogleNeed,
      why: r.why,
      access: r.access as GoogleAccessFound | null,
      checkedAt: r.checked_at,
    })),
  };
}

/** Names the project the runs' queries are launched in and billed to; null for none. Owners only. */
export async function setGoogleProject(client: Db, orgId: string, project: string | null): Promise<void> {
  // The generated argument leaves out that it takes null.
  const { error } = await client.rpc('set_google_project', { target_org: orgId, google_project: project as string });
  if (error) throw error;
}

/** Adds what an agent needs, or with no agent, something to check; the same again changes what it is needed for. Owners only. */
export async function addGoogleResource(client: Db, orgId: string, r: { resource: string; needs: GoogleNeed; agentId?: string | null; why?: string | null }): Promise<string> {
  const { data, error } = await client.rpc('add_google_resource', { target_org: orgId, resource: r.resource, needs: r.needs, ...(r.agentId ? { target_agent: r.agentId } : {}), ...(r.why ? { why: r.why } : {}) });
  if (error) throw error;
  return data;
}

/** Owners only. What the customer granted in Google Cloud stays: they take it away there. */
export async function removeGoogleResource(client: Db, id: string): Promise<void> {
  const { error } = await client.rpc('remove_google_resource', { target_resource: id });
  if (error) throw error;
}

/** Asks Google about every resource, as the account each agent uses, and keeps the answers; the projects its account sees. Owners only. */
export async function checkGoogleCloud(engine: EngineAccess, orgId: string): Promise<{ projects: string[]; unsure: number }> {
  return callEngine(engine, 'POST', '/google-cloud/check', { orgId }, ENGINE_TIMEOUT_MS.slow);
}

// Agents. Members read the agents they may see (not those set to «none» for
// them); only owners add or remove agents, through create_agent and delete_agent.

interface AgentRow {
  id: string;
  org_id: string;
  name: string;
  ghost: AgentGhost;
  appearance?: unknown;
  is_main?: boolean;
  department: Department;
  member_default: AgentLevel;
  runner: AgentRunner;
  description: string | null;
  schedule: string | null;
  accounts: string[] | null;
  secrets?: Record<string, string> | null;
  fills_spare?: boolean | null;
  google_access?: AgentGoogleAccess | null;
  reports_to?: string | null;
  reports_to_agent?: string | null;
  created_at: string;
}

export function agentFromRow(r: AgentRow): Agent {
  return {
    id: r.id,
    orgId: r.org_id,
    name: r.name,
    ghost: r.ghost,
    appearance: appearanceFrom(r.appearance),
    isMain: r.is_main ?? false,
    department: r.department,
    memberDefault: r.member_default,
    runner: r.runner ?? 'chat',
    description: r.description ?? null,
    schedule: r.schedule ?? null,
    accounts: r.accounts ?? null,
    secrets: r.secrets ?? {},
    fillsSpare: r.fills_spare ?? false,
    googleAccess: r.google_access ?? 'off',
    reportsTo: r.reports_to ?? null,
    reportsToAgent: r.reports_to_agent ?? null,
    createdAt: r.created_at,
  };
}

const AGENT_COLUMNS = 'id, org_id, name, ghost, appearance, is_main, department, member_default, runner, description, schedule, accounts, secrets, fills_spare, google_access, reports_to, reports_to_agent, created_at';

/** The organisation's agents, oldest first. */
export async function listAgents(client: Db, orgId: string): Promise<Agent[]> {
  const { data, error } = await client
    .from('agents')
    .select(AGENT_COLUMNS)
    .eq('org_id', orgId)
    .order('created_at');
  if (error) throw error;
  return rowsAs<AgentRow>()(data).map(agentFromRow);
}

/**
 * The agents every member of the organisation may see (agents_every_member_sees): what a turn nobody asked
 * for reads (settings.ts, membersOnly). The engine's alone: a person is refused.
 */
export async function agentsEveryMemberSees(client: Db, orgId: string): Promise<Set<string>> {
  const { data, error } = await client.rpc('agents_every_member_sees', { target_org: orgId });
  if (error) throw error;
  return new Set(((data ?? []) as unknown[]).map(String));
}

/**
 * What each agent on a runner is given beyond connected accounts: the repos it clones (agents.repos) and the
 * names of the organisation's keys it gets (agents.secrets, `{VARIABLE: name}`). Names only: a key's value is
 * in the vault and never read here.
 */
export interface AgentRunnerSetup {
  agentId: string;
  /** `starts`: the GitHub workflows it may start there (agents.repos `ci`); `workflows`: it may change them. */
  repos: Array<{ repo: string; write: boolean; starts?: string[]; workflows?: true }>;
  keys: string[];
}

export async function listAgentRunnerSetup(client: Db, orgId: string): Promise<AgentRunnerSetup[]> {
  const { data, error } = await client
    .from('agents')
    .select('id, repos, secrets')
    .eq('org_id', orgId)
    .order('created_at');
  if (error) throw error;
  return rowsAs<{ id: string; repos: Array<{ repo: string; write?: boolean; ci?: { start?: Record<string, unknown> }; workflows?: boolean }> | null; secrets: Record<string, string> | null }>()(data).map((r) => ({
    agentId: r.id,
    repos: (r.repos ?? []).map((x) => ({
      repo: x.repo,
      write: x.write === true,
      ...(x.ci ? { starts: Object.keys(x.ci.start ?? {}) } : {}),
      ...(x.workflows ? { workflows: true as const } : {}),
    })),
    keys: Object.values(r.secrets ?? {}),
  }));
}

export async function getAgent(client: Db, id: string): Promise<Agent | null> {
  const { data, error } = await client.from('agents').select(AGENT_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? agentFromRow(rowAs<AgentRow>()(data)) : null;
}

/** An agent's instructions in full (agents.task, its agentes/<slug>/AGENTS.md): for whoever may see it. Null when it has none, or isn't there. */
export async function getAgentInstructions(client: Db, agentId: string): Promise<string | null> {
  const { data, error } = await client.from('agents').select('task').eq('id', agentId).maybeSingle();
  if (error) throw error;
  return data?.task ?? null;
}

/** What an owner changes of an agent itself: only the fields given. A null description clears its line. */
export interface AgentPatch {
  name?: string;
  ghost?: AgentGhost;
  department?: Department;
  description?: string | null;
  /** Its instructions; the engine writes them to the record on its next tick. */
  task?: string;
}

/** Changes an agent's own fields. Owners only (update_agent). */
export async function updateAgent(client: Db, agentId: string, patch: AgentPatch): Promise<void> {
  const { error } = await client.rpc('update_agent', { target_agent: agentId, patch });
  if (error) throw error;
}

/** Adds an agent to the organisation's team. Owners only. */
export async function createAgent(client: Db, a: NewAgent): Promise<Agent> {
  const { data, error } = await client
    .rpc('create_agent', {
      target_org: a.orgId,
      name: a.name.trim(),
      ghost: a.ghost,
      department: a.department,
      description: a.description?.trim() || null,
    })
    .single();
  if (error) throw error;
  return agentFromRow(rowAs<AgentRow>()(data));
}

/** Whether an agent has ever had a thread you can see: Secretaría's first hello happens only once (welcome-and-spaces.md). */
export async function agentHasThreads(client: Db, agentId: string): Promise<boolean> {
  // Its own chat: a draft's conversation is with the main agent too, and is not a hello.
  const { data, error } = await client.from('threads').select('id').eq('agent_id', agentId).eq('kind', 'agent').limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Dirección's interview of a space (direccion-goes-after-you.md): where it stands, or null when it never had one. */
export async function getInterview(client: Db, orgId: string): Promise<SpaceInterview | null> {
  const { data, error } = await client.from('space_interviews').select('org_id, status, covered').eq('org_id', orgId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as { org_id: string; status: string; covered: string[] | null };
  // A status this build doesn't know reads as over: nothing to show (readers are tolerant).
  const status = (INTERVIEW_STATUSES as readonly string[]).includes(row.status) ? (row.status as InterviewStatus) : 'done';
  return { orgId: row.org_id, status, covered: row.covered ?? [] };
}

/** Dirección offers its interview, once, to a space that never had one; false when it had one or was busy. */
export async function offerInterview(engine: EngineAccess, agentId: string): Promise<{ offered: boolean }> {
  return callEngine(engine, 'POST', `/agents/${agentId}/interview`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

/** What the space has that Dirección grows by, as this person may see it (space_growth), and whether they want it shown. */
export async function getSpaceGrowth(client: Db, orgId: string): Promise<SpaceGrowth> {
  const { data, error } = await client.rpc('space_growth', { target_org: orgId }).single();
  if (error) throw error;
  const { shown, ...counts } = data;
  return { counts, shown };
}

/** The signed-in person sees Dirección's level and its bars, or not, in every space of theirs. */
export async function showGrowth(client: Db, shown: boolean): Promise<void> {
  const { error } = await client.rpc('show_growth', { shown });
  if (error) throw error;
}

/** Dirección's proposals of ways in for a space (direccion-goes-after-you.md): how each was answered. Unknown ways are left out. */
export async function listWaysIn(client: Db, orgId: string): Promise<WayInRow[]> {
  const { data, error } = await client.from('ways_in').select('way, offered_at, answer').eq('org_id', orgId);
  if (error) throw error;
  return ((data ?? []) as Array<{ way: string; offered_at: string; answer: string | null }>)
    .filter((r) => isWayKey(r.way))
    .map((r) => ({
      way: r.way as WayKey,
      offeredAt: r.offered_at,
      answer: (WAY_ANSWERS as readonly string[]).includes(r.answer ?? '') ? (r.answer as WayAnswer) : null,
    }));
}

/** A member answers Dirección's proposal from its card: a no is never proposed again. */
export async function answerWayIn(client: Db, orgId: string, way: WayKey, answer: WayAnswer): Promise<void> {
  const { error } = await client.rpc('answer_way_in', { target_org: orgId, target_way: way, answer });
  if (error) throw error;
}

/** Removes an agent from its team. Owners only. */
export async function deleteAgent(client: Db, id: string): Promise<void> {
  const { error } = await client.rpc('delete_agent', { agent_id: id });
  if (error) throw error;
}

/** Which connected accounts the agent may use: the providers, or null for every one. Owners only. */
export async function setAgentAccounts(client: Db, agentId: string, providers: readonly string[] | null): Promise<void> {
  const { error } = await client.rpc('set_agent_accounts', { target_agent: agentId, providers });
  if (error) throw error;
}

/**
 * The organisation's keys an agent gets, by name (set_agent_keys; secrets-from-the-app.md, slice 2): every one it
 * should keep. A kept key keeps its variable; a new one gets its name in capitals. Owners only.
 */
export async function setAgentKeys(client: Db, agentId: string, names: readonly string[]): Promise<void> {
  const { error } = await client.rpc('set_agent_keys', { target_agent: agentId, names });
  if (error) throw error;
}

/** Which Google Cloud account an agent on our runner gets: none, the organisation's, or one of its own (set_agent_google). Owners only. */
export async function setAgentGoogle(client: Db, agentId: string, access: AgentGoogleAccess): Promise<void> {
  const { error } = await client.rpc('set_agent_google', { target_agent: agentId, access });
  if (error) throw error;
}

/**
 * Whether an agent on our runner gets extra runs while the organisation's Claude subscription has spare weekly use
 * (set_agent_fills_spare; the engine's spareCredit.ts). Owners only.
 */
export async function setAgentFillsSpare(client: Db, agentId: string, fills: boolean): Promise<void> {
  const { error } = await client.rpc('set_agent_fills_spare', { target_agent: agentId, fills });
  if (error) throw error;
}

/**
 * How an agent's ghost is dressed (set_agent_appearance, ghost-creator.md): the part in each slot, or null for its own
 * ghost again. Owners only; the database refuses a part it doesn't know or one in the wrong slot.
 */
export async function setAgentAppearance(client: Db, agentId: string, appearance: AgentAppearance | null): Promise<void> {
  const { error } = await client.rpc('set_agent_appearance', { target_agent: agentId, appearance });
  if (error) throw error;
}

/** The parts a ghost can wear (public.ghost_parts), in the screen's order: the one list, read by anyone signed in. */
export async function listGhostParts(client: Db): Promise<GhostPart[]> {
  const { data, error } = await client.from('ghost_parts').select('part, slot, name, model, model_bytes, picture, picture_box').order('position');
  if (error) throw error;
  return ghostPartsFrom(data);
}

/** Where a part's model is downloaded from: the public bucket, no sign-in needed. */
export function ghostPartUrl(client: Db, part: GhostPart): string {
  return client.storage.from(GHOST_PARTS_BUCKET).getPublicUrl(part.model).data.publicUrl;
}

/** Where a part's picture is read from (GhostPart.picture's file): the public bucket, no sign-in needed. */
export function ghostPictureUrl(client: Db, file: string): string {
  return client.storage.from(GHOST_PARTS_BUCKET).getPublicUrl(file).data.publicUrl;
}

/** Who an agent answers to: one member who may see it, who then gets everything it says in its chat. Owners only. */
export async function setAgentReportsTo(client: Db, agentId: string, userId: string): Promise<void> {
  const { error } = await client.rpc('set_agent_reports_to', { target_agent: agentId, person: userId });
  if (error) throw error;
}

/**
 * An agent answers to another agent of its organisation, as its helper: what it needs reaches that agent first, and
 * its person is that agent's. Owners only; never itself or a loop (set_agent_reports_to_agent).
 */
export async function setAgentReportsToAgent(client: Db, agentId: string, bossId: string): Promise<void> {
  const { error } = await client.rpc('set_agent_reports_to_agent', { target_agent: agentId, boss: bossId });
  if (error) throw error;
}

/**
 * An agent's own timetable from fields, or null for «only when asked» (set_agent_schedule, which builds
 * the cron line; agent-sheet.md, slice 2). Owners only, for an agent on our runner or the main agent.
 * Returns the line stored, which counts from now.
 */
export async function setAgentSchedule(client: Db, agentId: string, when: ScheduleWhen | null): Promise<string | null> {
  const { data, error } = await client.rpc('set_agent_schedule', {
    target_agent: agentId,
    kind: when?.kind ?? null,
    weekdays: when && when.kind !== 'monthly' ? when.weekdays : null,
    month_day: when?.kind === 'monthly' ? when.monthDay : null,
    hour: when?.hour ?? null,
    minute: when?.minute ?? null,
    every_hours: when?.kind === 'hours' ? when.everyHours : null,
    until_hour: when?.kind === 'hours' ? when.untilHour : null,
  });
  if (error) throw error;
  return (data as string | null) ?? null;
}

// Who may use each agent: owners set it per agent and member (set_agent_access);
// everyone reads their own levels.

interface AgentAccessRow {
  user_id: string;
  display_name: string;
  role: MembershipRole;
  level: AgentLevel;
  is_default: boolean;
}

/** Every member's level on this agent, owners first. Owners only. */
export async function listAgentAccess(client: Db, agentId: string): Promise<AgentAccess[]> {
  const { data, error } = await client.rpc('list_agent_access', { target_agent: agentId });
  if (error) throw error;
  return ((data ?? []) as AgentAccessRow[]).map((r) => ({
    userId: r.user_id,
    displayName: r.display_name,
    role: r.role,
    level: r.level,
    isDefault: r.is_default,
  }));
}

/** Sets one member's level on one agent. Owners only; an owner's own level never changes. */
export async function setAgentAccess(client: Db, agentId: string, userId: string, level: AgentLevel): Promise<void> {
  const { error } = await client.rpc('set_agent_access', { target_agent: agentId, member: userId, new_level: level });
  if (error) throw error;
}

/** Who is in an agent's chat, owners first: everyone who may see it, with whether they write. For anyone in that chat. */
export async function listChatMembers(client: Db, agentId: string): Promise<ChatMember[]> {
  const { data, error } = await client.rpc('agent_chat_members', { target_agent: agentId });
  if (error) throw error;
  return ((data ?? []) as { user_id: string; display_name: string; role: MembershipRole; level: ChatMember['level'] }[]).map((r) => ({
    userId: r.user_id,
    displayName: r.display_name,
    role: r.role,
    level: r.level,
  }));
}

/** The signed-in person's level on each agent of the organisation they may see, by agent id. */
export async function myAgentLevels(client: Db, orgId: string): Promise<Record<string, AgentLevel>> {
  const { data, error } = await client.rpc('my_agent_levels', { target_org: orgId });
  if (error) throw error;
  return Object.fromEntries(((data ?? []) as { agent_id: string; level: AgentLevel }[]).map((r) => [r.agent_id, r.level]));
}

// The team chat (docs/plans/ongoing/team-chat.md): one chat per agent, shared
// like a group (group-chat-per-agent.md). What a person sees follows their
// level on each agent; they write only through chat_with and post_message, and
// new messages arrive through Realtime under the same rule.

/** The organisation's members, by name: for «pide acceso a …» and @mentions. */
export async function listMembers(client: Db, orgId: string): Promise<OrgMember[]> {
  const { data, error } = await client
    .from('memberships')
    .select('user_id, display_name, role')
    .eq('org_id', orgId)
    .order('display_name');
  if (error) throw error;
  return rowsAs<{ user_id: string; display_name: string; role: MembershipRole }>()(data).map((m) => ({ userId: m.user_id, displayName: m.display_name, role: m.role }));
}

interface ThreadListRow {
  id: string;
  kind: 'agent' | 'general';
  agent_id: string | null;
  title: string;
  created_at: string;
  last_message_at: string;
  last_author: string | null;
  last_text: string | null;
  last_voice_ms: number | null;
  unread: boolean;
}

/** The chats the person may see, newest first, General among them; with `agentId`, only that agent's. */
export async function listThreads(client: Db, orgId: string, agentId?: string): Promise<ChatThread[]> {
  const { data, error } = await client.rpc('my_threads', { target_org: orgId, target_agent: agentId ?? null });
  if (error) throw error;
  return ((data ?? []) as ThreadListRow[]).map((r) => ({
    id: r.id,
    kind: r.kind,
    agentId: r.agent_id,
    title: r.title,
    createdAt: r.created_at,
    lastMessageAt: r.last_message_at,
    lastAuthor: r.last_author,
    lastText: r.last_text,
    lastVoiceMs: r.last_voice_ms ?? null,
    unread: r.unread,
  }));
}

export interface ThreadHead {
  id: string;
  orgId: string;
  /** `draft`: the conversation an agent is created in, with the main agent (agent-builder.md). */
  kind: 'agent' | 'general' | 'draft';
  /** Null in General, the people's chat (general-chat.md). */
  agentId: string | null;
  title: string;
  /** The message pinned at the top, if any (chat-like-whatsapp.md, phase 2). */
  pinnedMessage: string | null;
}

interface ThreadHeadRow {
  id: string;
  org_id: string;
  kind: 'agent' | 'general' | 'draft';
  agent_id: string | null;
  title: string;
  pinned_message: string | null;
}

const threadHead = (r: ThreadHeadRow): ThreadHead => ({
  id: r.id,
  orgId: r.org_id,
  kind: r.kind,
  agentId: r.agent_id,
  title: r.title,
  pinnedMessage: r.pinned_message ?? null,
});

const THREAD_HEAD_COLUMNS = 'id, org_id, kind, agent_id, title, pinned_message';

export async function getThread(client: Db, id: string): Promise<ThreadHead | null> {
  const { data, error } = await client.from('threads').select(THREAD_HEAD_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? threadHead(rowAs<ThreadHeadRow>()(data)) : null;
}

interface MessageRow {
  id: string;
  thread_id: string;
  author_kind: 'person' | 'agent';
  author_user: string | null;
  author_agent: string | null;
  author_name: string;
  parts: MessagePart[];
  state?: 'working' | 'done' | 'failed';
  steps?: string[];
  routine_id?: string | null;
  reply_to?: string | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  retry_at?: string | null;
  step_items?: unknown;
  stopped_at?: string | null;
  import_key?: string | null;
  short_of?: string | null;
  short_answer?: string | null;
  ping?: string | null;
  created_at: string;
}

export function messageFromRow(r: MessageRow): ChatMessage {
  return {
    id: r.id,
    threadId: r.thread_id,
    authorKind: r.author_kind,
    authorUserId: r.author_user,
    authorAgentId: r.author_agent,
    authorName: r.author_name,
    parts: Array.isArray(r.parts) ? r.parts : [],
    state: r.state ?? 'done',
    steps: Array.isArray(r.steps) ? r.steps : [],
    stepItems: parseStepItems(r.step_items),
    routineId: r.routine_id ?? null,
    replyTo: r.reply_to ?? null,
    editedAt: r.edited_at ?? null,
    deletedAt: r.deleted_at ?? null,
    retryAt: r.retry_at ?? null,
    stoppedAt: r.stopped_at ?? null,
    importKey: r.import_key ?? null,
    shortOf: r.short_of ?? null,
    shortAnswer: r.short_answer ?? null,
    ping: r.ping ?? null,
    createdAt: r.created_at,
  };
}

export const MESSAGE_COLUMNS = 'id, thread_id, author_kind, author_user, author_agent, author_name, parts, state, steps, step_items, routine_id, reply_to, edited_at, deleted_at, retry_at, stopped_at, import_key, short_of, short_answer, ping, created_at';

/** How many messages a chat reads as it opens (its list begins with fewer, useChat.ts), and how many more each time the person scrolls to its top. */
export const CHAT_PAGE = 300;

/**
 * A thread's latest messages, oldest first; with `before`, the latest up to that moment. Those of that very moment
 * come again: a page may have ended between two of them.
 */
export async function listMessages(client: Db, threadId: string, limit = CHAT_PAGE, before: string | null = null): Promise<ChatMessage[]> {
  let q = client.from('messages').select(MESSAGE_COLUMNS).eq('thread_id', threadId);
  if (before) q = q.lte('created_at', before);
  const { data, error } = await q
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return rowsAs<MessageRow>()(data).map(messageFromRow).reverse();
}

/** The most PostgREST returns in one read (supabase/config.toml, `max_rows`). */
const PAGE = 1000;

/** How many messages a search of a chat finds at a time. */
export const SEARCH_PAGE = 30;

/** Where a search of a chat goes on from: before this message or, without its id, from that moment back, itself included. */
export interface SearchFrom {
  createdAt: string;
  id: string | null;
}

/**
 * The messages of a whole thread that hold every word asked, newest first, SEARCH_PAGE at a time: in any order,
 * accents and case aside, a voice note by its transcript, never a deleted one. `next` asks for the following page;
 * null when there is none. Read through the messages' own policy: whoever may not read the thread finds nothing.
 */
export async function searchMessages(client: Db, threadId: string, query: string, from: SearchFrom | null = null): Promise<{ found: ChatMessage[]; next: SearchFrom | null }> {
  const { data, error } = await client
    .rpc('search_messages', { target_thread: threadId, query, before_at: from?.createdAt ?? null, before_id: from?.id ?? null, max_found: SEARCH_PAGE })
    .select(MESSAGE_COLUMNS);
  if (error) throw error;
  const found = (rowsAs<MessageRow>()(data) as MessageRow[]).map(messageFromRow);
  const last = found[found.length - 1];
  return { found, next: last && found.length === SEARCH_PAGE ? { createdAt: last.createdAt, id: last.id } : null };
}

/** One message of a thread, whatever its age (the pinned one). Null when it isn't in this thread, or the person doesn't see it. */
export async function getMessage(client: Db, threadId: string, messageId: string): Promise<ChatMessage | null> {
  const { data, error } = await client.from('messages').select(MESSAGE_COLUMNS).eq('id', messageId).eq('thread_id', threadId).maybeSingle();
  if (error) throw error;
  return data ? messageFromRow(rowAs<MessageRow>()(data)) : null;
}

/**
 * A thread's messages from `messageId` up to `before`, oldest first: what the chat loads back to a message older
 * than its window (listMessages), so a card's «Ver en el chat» or its search can go to it. Those of the moment
 * `before` come again, as in listMessages: the window may have ended between two of them.
 * Read through the messages' own policy: null when the message isn't in this thread, or the person doesn't see it.
 */
export async function listMessagesBackTo(client: Db, threadId: string, messageId: string, before: string | null): Promise<ChatMessage[] | null> {
  const { data: target, error } = await client
    .from('messages')
    .select('created_at')
    .eq('id', messageId)
    .eq('thread_id', threadId)
    .maybeSingle();
  if (error) throw error;
  if (!target) return null;
  const rows: MessageRow[] = [];
  for (;;) {
    let q = client.from('messages').select(MESSAGE_COLUMNS).eq('thread_id', threadId).gte('created_at', rowAs<{ created_at: string }>()(target).created_at);
    if (before) q = q.lte('created_at', before);
    const { data: read, error: pageError } = await q
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(rows.length, rows.length + PAGE - 1);
    if (pageError) throw pageError;
    const data = rowsAs<MessageRow>()(read);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows.map(messageFromRow);
  }
}

/** Words to send: where, whose, and what they answer or are about (at most one of the last four). */
export interface OutgoingWords {
  /** The message's id, a uuid made here: sent again with the same one, it is stored once. */
  id: string;
  body: string;
  /** The chat, or the agent whose chat it opens. */
  to: { threadId: string } | { agentId: string };
  /** Whose it is, by their account: refused (28000) when somebody else is signed in by the time it goes. */
  sender?: string;
  quote?: string | null;
  decisionId?: string;
  /** The title of the agent's photo proposal. */
  proposal?: string;
  actionId?: string;
}

/** A database call that failed, with the HTTP status it came with (0: nothing answered): whether to try again depends on it. */
export class DatabaseCallError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'DatabaseCallError';
  }
}

/** Writes a message once, however many times it is sent (send_message). The agent's reply is asked for apart (askAgent). */
export async function sendWords(client: Db, words: OutgoingWords): Promise<ChatMessage> {
  const { data, error, status } = await client
    .rpc('send_message', {
      message_id: words.id,
      body: words.body,
      target_thread: 'threadId' in words.to ? words.to.threadId : null,
      target_agent: 'agentId' in words.to ? words.to.agentId : null,
      sender: words.sender ?? null,
      quoted: words.quote ?? null,
      about_decision: words.decisionId ?? null,
      about_proposal: words.proposal ?? null,
      about_action: words.actionId ?? null,
    })
    .single();
  if (error) throw new DatabaseCallError(error.code ?? '', status, error.message);
  return messageFromRow(rowAs<MessageRow>()(data));
}

/** The decisions of the organisation the signed-in person has asked an agent about: «Preguntaste» in the deck. */
export async function listAskedDecisions(client: Db, orgId: string, userId: string): Promise<Set<string>> {
  const { data, error } = await client
    .from('messages')
    .select('parts')
    .eq('org_id', orgId)
    .eq('author_user', userId)
    // `parts` is jsonb: PostgREST wants JSON here. Given an array, supabase-js writes a Postgres array literal (`cs.{…}`), which is a 400.
    .contains('parts', JSON.stringify([{ type: 'decision_quote' }]))
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const ids = new Set<string>();
  for (const m of rowsAs<{ parts: MessagePart[] }>()(data)) for (const p of m.parts) if (isDecisionQuotePart(p)) ids.add(p.decisionId);
  return ids;
}

/** Changes the words of your own text message, within 15 minutes. */
export async function editMessage(client: Db, messageId: string, body: string): Promise<ChatMessage> {
  const { data, error } = await client.rpc('edit_message', { target_message: messageId, body }).single();
  if (error) throw error;
  return messageFromRow(rowAs<MessageRow>()(data));
}

/**
 * Stops an agent's reply while it is being written («Detener la respuesta»): it ends at once with the
 * words it had, and the engine writing it stops the model. Returns the message as it is now.
 */
export async function stopReply(client: Db, messageId: string): Promise<ChatMessage> {
  const { data, error } = await client.rpc('stop_reply', { target_message: messageId }).single();
  if (error) throw error;
  return messageFromRow(rowAs<MessageRow>()(data));
}

/** Deletes your own message for everyone, its audio too (the engine removes it). */
export async function deleteMessage(engine: EngineAccess, messageId: string): Promise<void> {
  await callEngine(engine, 'DELETE', `/messages/${encodeURIComponent(messageId)}`);
}

/** Pins a message at the top of its chat; null unpins. */
export async function pinMessage(client: Db, threadId: string, messageId: string | null): Promise<void> {
  const { error } = await client.rpc('pin_message', { target_thread: threadId, target_message: messageId });
  if (error) throw error;
}

/** Forwards a message to an agent, into its chat; the agent answers it once asked (askAgent). Returns the new message. */
export async function forwardToAgent(client: Db, messageId: string, agentId: string): Promise<ChatMessage> {
  const { data, error } = await client.rpc('forward_to_agent', { target_message: messageId, target_agent: agentId }).single();
  if (error) throw error;
  return messageFromRow(rowAs<MessageRow>()(data));
}

/** Reacts with an emoji, replacing yours; null takes it away. */
export async function reactTo(client: Db, messageId: string, emoji: string | null): Promise<void> {
  const { error } = await client.rpc('react', { target_message: messageId, emoji: emoji ?? '' });
  if (error) throw error;
}

interface ReactionRow {
  message_id: string;
  user_id: string;
  emoji: string;
}

const reactionFromRow = (r: ReactionRow): Reaction => ({ messageId: r.message_id, userId: r.user_id, emoji: r.emoji });

/** Every reaction in a chat. */
export async function listReactions(client: Db, threadId: string): Promise<Reaction[]> {
  const { data, error } = await client.from('message_reactions').select('message_id, user_id, emoji').eq('thread_id', threadId).limit(5000);
  if (error) throw error;
  return ((data ?? []) as ReactionRow[]).map(reactionFromRow);
}

/**
 * Reactions as they change, live: `onChange(reaction, removed)`. `onLive` runs
 * each time the subscription (re)starts delivering, as in subscribeToThread:
 * the caller reloads then.
 */
export function subscribeToReactions(
  client: Db,
  threadId: string,
  onChange: (r: Reaction, removed: boolean) => void,
  onLive?: () => void,
  onTrouble?: (kind: RealtimeTrouble) => void,
): () => void {
  const channel = keepSubscribed(
    client,
    `reactions:${threadId}`,
    [
      {
        type: 'postgres_changes',
        filter: { event: '*', schema: 'public', table: 'message_reactions', filter: `thread_id=eq.${threadId}` },
        on: (payload) => {
          if (payload.eventType === 'DELETE') onChange(reactionFromRow(payload.old as unknown as ReactionRow), true);
          else onChange(reactionFromRow(payload.new as unknown as ReactionRow), false);
        },
      },
    ],
    { onLive, onTrouble },
  );
  return channel.stop;
}

/**
 * Marks the chat read up to now. True when a push of it may be on another phone of the person's: `sendPushes` then
 * takes it away at once. `device` is this phone's own token, null on the web.
 */
export async function markThreadRead(client: Db, threadId: string, device: string | null): Promise<boolean> {
  const { data, error } = await client.rpc('mark_thread_read', { target_thread: threadId, on_device: device });
  if (error) throw error;
  return data === true;
}

/** Has the engine send the pushes that wait, instead of on its next round. */
export async function sendPushes(engine: EngineAccess): Promise<void> {
  await callEngine(engine, 'POST', '/pushes', {});
}

/** When the signed-in person last read the chat; null if never. Read before marking it, it is where «sin leer» begins. */
export async function myReadMark(client: Db, threadId: string): Promise<string | null> {
  const { data, error } = await client.from('thread_reads').select('read_at').eq('thread_id', threadId).maybeSingle();
  if (error) throw error;
  return rowAs<{ read_at: string }>()(data)?.read_at ?? null;
}

/**
 * Up to when everyone else in the chat has read it (two blue ticks,
 * chat-like-whatsapp.md): an instant, '-infinity' while someone hasn't opened
 * it, null when nobody else reads it. Never who.
 */
export async function readByAllUntil(client: Db, threadId: string): Promise<string | null> {
  const { data, error } = await client.rpc('thread_read_by_all', { target_thread: threadId });
  if (error) throw error;
  return (data as string | null) ?? null;
}

/**
 * Calls `onMessage` for each new or changed message in the thread, live (an
 * agent's reply changes as it is written); returns how to stop. `onLive` runs
 * each time the subscription (re)starts delivering: whatever changed before
 * that was missed, so the caller reloads then. `onTrouble` hears when the
 * connection has a problem (RealtimeTrouble); it recovers on its own.
 */
export function subscribeToThread(
  client: Db,
  threadId: string,
  onMessage: (m: ChatMessage) => void,
  onLive?: () => void,
  onHead?: (h: { pinnedMessage: string | null }) => void,
  onTrouble?: (kind: RealtimeTrouble) => void,
): () => void {
  const channel = keepSubscribed(
    client,
    `thread:${threadId}`,
    [
      {
        type: 'postgres_changes',
        filter: { event: '*', schema: 'public', table: 'messages', filter: `thread_id=eq.${threadId}` },
        on: (payload) => {
          if (payload.eventType !== 'DELETE') onMessage(messageFromRow(payload.new as unknown as MessageRow));
        },
      },
      // The chat's own row: what is pinned at the top changes live.
      {
        type: 'postgres_changes',
        filter: { event: 'UPDATE', schema: 'public', table: 'threads', filter: `id=eq.${threadId}` },
        on: (payload) => onHead?.({ pinnedMessage: (payload.new as { pinned_message?: string | null }).pinned_message ?? null }),
      },
    ],
    { onLive, onTrouble },
  );
  return channel.stop;
}

/** Asks the thread's agent to answer its last message; resolves when it has. */
export async function askAgent(engine: EngineAccess, threadId: string): Promise<{ replied: boolean }> {
  return callEngine(engine, 'POST', `/threads/${threadId}/reply`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

/** A newly added agent introduces itself in a thread of its own; returns that thread. */
export async function agentHello(engine: EngineAccess, agentId: string): Promise<{ threadId: string }> {
  return callEngine(engine, 'POST', `/agents/${agentId}/hello`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

// Agent drafts (agent-builder.md, slice 2) -------------------------------------------------

interface AgentDraftRow {
  id: string;
  org_id: string;
  thread_id: string;
  created_by: string | null;
  agent_id: string | null;
  name: string | null;
  ghost: AgentGhost;
  department: Department | null;
  description: string | null;
  task: string | null;
  accounts: string[] | null;
  routines: Array<{ title: string; instruction: string; kind: RoutineDraft['kind']; weekdays: Weekday[] | null; month_day: number | null; hour: number; minute: number }> | null;
  trial?: { text?: unknown; ran_at?: unknown } | null;
  status: AgentDraft['status'];
  created_at: string;
  updated_at: string;
}

const AGENT_DRAFT_COLUMNS = 'id, org_id, thread_id, created_by, agent_id, name, ghost, department, description, task, accounts, routines, trial, status, created_at, updated_at';

export function agentDraftFromRow(r: AgentDraftRow): AgentDraft {
  return {
    id: r.id,
    orgId: r.org_id,
    threadId: r.thread_id,
    createdBy: r.created_by,
    agentId: r.agent_id,
    name: r.name,
    ghost: r.ghost,
    department: r.department,
    description: r.description,
    task: r.task,
    accounts: r.accounts,
    routines: (r.routines ?? []).map((x) => ({
      title: x.title,
      instruction: x.instruction,
      kind: x.kind,
      weekdays: x.weekdays ?? null,
      monthDay: x.month_day ?? null,
      hour: x.hour,
      minute: x.minute ?? 0,
    })),
    // A trial missing its text or time is read as none (tolerant reader).
    trial: typeof r.trial?.text === 'string' && typeof r.trial.ran_at === 'string' ? { text: r.trial.text, ranAt: r.trial.ran_at } : null,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** «Seguir» on «Nuevo agente»: the conversation with the main agent opens with the owner's words, and its draft beside it. */
export async function createAgentDraft(client: Db, orgId: string, firstMessage: string): Promise<AgentDraft> {
  const { data, error } = await client.rpc('create_agent_draft', { target_org: orgId, body: firstMessage.trim() }).single();
  if (error) throw error;
  return agentDraftFromRow(rowAs<AgentDraftRow>()(data));
}

export async function getAgentDraft(client: Db, draftId: string): Promise<AgentDraft | null> {
  const { data, error } = await client.from('agent_drafts').select(AGENT_DRAFT_COLUMNS).eq('id', draftId).maybeSingle();
  if (error) throw error;
  return data ? agentDraftFromRow(rowAs<AgentDraftRow>()(data)) : null;
}

/** The draft a draft's conversation belongs to: where a link to that conversation opens. */
export async function getAgentDraftByThread(client: Db, threadId: string): Promise<AgentDraft | null> {
  const { data, error } = await client.from('agent_drafts').select(AGENT_DRAFT_COLUMNS).eq('thread_id', threadId).maybeSingle();
  if (error) throw error;
  return data ? agentDraftFromRow(rowAs<AgentDraftRow>()(data)) : null;
}

/** The drafts left half made, newest first: Equipo shows each as «Agente a medio crear». Owners only (row-level security). */
export async function listOpenAgentDrafts(client: Db, orgId: string): Promise<AgentDraft[]> {
  const { data, error } = await client
    .from('agent_drafts')
    .select(AGENT_DRAFT_COLUMNS)
    .eq('org_id', orgId)
    .eq('status', 'open')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return rowsAs<AgentDraftRow>()(data).map(agentDraftFromRow);
}

/** «Ajustar con …»: the conversation with the main agent this agent was made in, or a new one if it has none. Owners only. */
export async function adjustAgent(client: Db, agentId: string): Promise<AgentDraft> {
  const { data, error } = await client.rpc('adjust_agent', { target_agent: agentId }).single();
  if (error) throw error;
  return agentDraftFromRow(rowAs<AgentDraftRow>()(data));
}

/** Discards a draft left half made; its conversation stays. */
export async function abandonAgentDraft(client: Db, draftId: string): Promise<void> {
  const { error } = await client.rpc('abandon_agent_draft', { target_draft: draftId });
  if (error) throw error;
}

/** The draft as the main agent writes it: the card above the conversation follows it live. */
export function subscribeToAgentDraft(client: Db, draftId: string, onDraft: (d: AgentDraft) => void, onLive?: () => void): () => void {
  const channel = keepSubscribed(
    client,
    `agent-draft:${draftId}`,
    [
      {
        type: 'postgres_changes',
        filter: { event: 'UPDATE', schema: 'public', table: 'agent_drafts', filter: `id=eq.${draftId}` },
        on: (payload) => onDraft(agentDraftFromRow(payload.new as unknown as AgentDraftRow)),
      },
    ],
    { onLive },
  );
  return channel.stop;
}

/**
 * «Que empiece»: the engine starts the agent as the person and writes its instructions to the
 * organisation's record. Returns the new agent's id.
 */
export async function startAgentDraft(engine: EngineAccess, draftId: string): Promise<{ agentId: string }> {
  return callEngine(engine, 'POST', `/agent-drafts/${draftId}/start`, undefined, ENGINE_TIMEOUT_MS.slow);
}

/**
 * «Probar»: the engine runs the draft once with only the tools that read and keeps what it would
 * have done today in the draft (the card shows it). `ran` is false when no answer came (the
 * conversation says why).
 */
export async function tryAgentDraft(engine: EngineAccess, draftId: string): Promise<{ ran: boolean }> {
  return callEngine(engine, 'POST', `/agent-drafts/${draftId}/trial`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

/** An app an organisation asked us to connect (connectors.md, phase 0: demand decides what comes next). */
export interface ConnectorRequest {
  name: string;
  requestedByName: string;
  createdAt: string;
}

/** Asks for a connector Conexiones does not list. Any member may; asking twice for the same app changes nothing. */
export async function requestConnector(client: Db, orgId: string, name: string): Promise<void> {
  const { error } = await client.rpc('request_connector', { target_org: orgId, wanted: name });
  if (error) throw error;
}

/** What the organisation has asked for, newest first. */
export async function listConnectorRequests(client: Db, orgId: string): Promise<ConnectorRequest[]> {
  const { data, error } = await client
    .from('connector_requests')
    .select('name, requested_by_name, created_at')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({ name: r.name, requestedByName: r.requested_by_name, createdAt: r.created_at }));
}

// Agent runs: what the agents did, on their own or when asked
// (supabase/migrations/20261121100000_agent_runners.sql). Read only: the engine records them.

const RUN_COLUMNS = 'id, org_id, agent_id, origin, state, summary, headline, noteworthy, decisions_opened, started_at, finished_at';

interface AgentRunRow {
  id: string;
  org_id: string;
  agent_id: string;
  origin: 'person' | 'schedule' | 'routine' | 'fill' | 'answer' | 'wake' | 'event';
  state: 'running' | 'done' | 'failed' | 'skipped';
  summary: string | null;
  headline: string | null;
  noteworthy: boolean;
  decisions_opened: number;
  started_at: string;
  finished_at: string | null;
}

export function agentRunFromRow(r: AgentRunRow): AgentRun {
  return {
    id: r.id,
    orgId: r.org_id,
    agentId: r.agent_id,
    origin: r.origin,
    state: r.state,
    summary: r.summary,
    headline: r.headline,
    noteworthy: r.noteworthy,
    decisionsOpened: r.decisions_opened,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  };
}

/** A photo's row as this app reads it: `drawn_*`, the whole photo (`blocks` and `proposal` are for older apps, photoForOlderApps). */
interface AgentPhotoRow {
  agent_id: string;
  drawn_blocks: unknown;
  drawn_proposal: unknown;
  archived: unknown;
  skipped: SkippedBlock[];
  updated_at: string;
  error: string | null;
  settings: unknown;
}

const AGENT_PHOTO_COLUMNS = 'agent_id, drawn_blocks, drawn_proposal, archived, skipped, updated_at, error, settings';

/** A stored proposal, if this app can draw its block: what the row holds was written by an engine that may be newer. */
export function drawableProposal(v: unknown): PhotoProposal | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as { title?: unknown; why?: unknown; block?: unknown };
  const block = drawableBlock(p.block);
  if (!block || typeof p.title !== 'string') return null;
  return { title: p.title, why: typeof p.why === 'string' ? p.why : null, block };
}

function agentPhotoFromRow(r: AgentPhotoRow): AgentPhoto {
  return {
    agentId: r.agent_id,
    blocks: drawableBlocks(r.drawn_blocks),
    proposal: drawableProposal(r.drawn_proposal),
    archived: drawableBlocks(r.archived),
    skipped: r.skipped,
    updatedAt: r.updated_at,
    error: r.error,
    settings: drawableWidgetSettings(r.settings),
  };
}

/** Every photo of the organisation's agents the person may see: Empresa's «Cómo va cada área» (agent-photo.md PR 4). */
export async function listAgentPhotos(client: Db, orgId: string): Promise<AgentPhoto[]> {
  const { data, error } = await client.from('agent_photos').select(AGENT_PHOTO_COLUMNS).eq('org_id', orgId);
  if (error) throw error;
  return rowsAs<AgentPhotoRow>()(data).map(agentPhotoFromRow);
}

/** An agent's photo, the blocks it keeps on its page (agent-photo.md); null when it has none. */
export async function getAgentPhoto(client: Db, agentId: string): Promise<AgentPhoto | null> {
  const { data, error } = await client.from('agent_photos').select(AGENT_PHOTO_COLUMNS).eq('agent_id', agentId).maybeSingle();
  if (error) throw error;
  return data ? agentPhotoFromRow(rowAs<AgentPhotoRow>()(data)) : null;
}

/** The days an agent has a panel of, newest first (agent-photo.md, «Days»). */
export async function listAgentPhotoDays(client: Db, agentId: string): Promise<string[]> {
  const { data, error } = await client.from('agent_photo_days').select('day').eq('agent_id', agentId).order('day', { ascending: false }).limit(MAX_PHOTO_DAYS);
  if (error) throw error;
  return data.map((r) => r.day);
}

/** An agent's panel of one day; null when it has none. */
export async function getAgentPhotoDay(client: Db, agentId: string, day: string): Promise<AgentPhotoDay | null> {
  const { data, error } = await client.from('agent_photo_days').select('agent_id, day, blocks, skipped, updated_at, error').eq('agent_id', agentId).eq('day', day).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = rowAs<{ agent_id: string; day: string; blocks: unknown; skipped: SkippedBlock[]; updated_at: string; error: string | null }>()(data);
  return { agentId: r.agent_id, day: r.day, blocks: drawableBlocks(r.blocks), skipped: r.skipped, updatedAt: r.updated_at, error: r.error };
}

export interface PhotoProposalRow {
  agent_id: string;
  proposal: PhotoProposal;
  updated_at: string;
  agents: { name: string; ghost: string; appearance?: unknown } | null;
  proposal_origin_message?: string | null;
  proposal_origin_title?: string | null;
}

/** A block an agent proposes for its photo, as a card of the deck: «Añadir» or «Ahora no». Pure. */
export function proposalCardFromRow(r: PhotoProposalRow, orgId: string): Decision {
  const name = r.agents?.name ?? 'Tu agente';
  return {
    id: `foto-${r.agent_id}`,
    orgId,
    recordId: '',
    sourcePath: '',
    area: '',
    kind: PROPOSAL_KIND,
    question: `¿Quieres ver «${r.proposal.title}» entre los widgets de ${name}?`,
    context: r.proposal.why ?? '',
    proposedBy: name,
    createdOn: r.updated_at.slice(0, 10),
    ruleProposal: null,
    recommendation: 'Añadir',
    ifYes: null,
    ifNo: null,
    quote: null,
    sources: [],
    dueOn: null,
    options: [],
    recommendedOption: null,
    highStakes: false,
    agent: r.agents ? { id: r.agent_id, name: r.agents.name, ghost: r.agents.ghost, appearance: appearanceFrom(r.agents.appearance) } : null,
    answer: null,
    closedAt: null,
    proposal: { agentId: r.agent_id, title: r.proposal.title, block: r.proposal.block },
    // Only the proposal that message wrote: one written later, by a run, has no chat to point at.
    origin: r.proposal_origin_message && r.proposal_origin_title === r.proposal.title ? { messageId: r.proposal_origin_message } : null,
  };
}

/** The blocks this organisation's agents propose for their photos, for whoever may talk to each, as cards. */
export async function listPhotoProposals(client: Db, orgId: string): Promise<Decision[]> {
  const [{ data, error }, levels] = await Promise.all([
    client
      .from('agent_photos')
      .select('agent_id, proposal:drawn_proposal, updated_at, proposal_origin_message, proposal_origin_title, agents(name, ghost, appearance)')
      .eq('org_id', orgId)
      .not('drawn_proposal', 'is', null),
    myAgentLevels(client, orgId),
  ]);
  if (error) throw error;
  return rowsAs<Omit<PhotoProposalRow, 'proposal'> & { proposal: unknown }>()(data).flatMap((r) => {
    const proposal = drawableProposal(r.proposal);
    return proposal && levels[r.agent_id] === 'talk' ? [proposalCardFromRow({ ...r, proposal }, orgId)] : [];
  });
}

/** «Añadir» or «Ahora no» to the block an agent proposes: the engine writes it into its record, as this person. */
export async function answerPhotoProposal(engine: EngineAccess, agentId: string, title: string, answer: 'add' | 'decline'): Promise<void> {
  await callEngine(engine, 'POST', `/agents/${encodeURIComponent(agentId)}/photo/proposal`, { title, answer }, ENGINE_TIMEOUT_MS.slow);
}

/** Puts one of an agent's blocks away, or brings it back: the engine writes it into its record, as this person. */
export async function movePhotoBlock(engine: EngineAccess, agentId: string, block: Block, move: 'archive' | 'restore'): Promise<void> {
  await callEngine(engine, 'POST', `/agents/${encodeURIComponent(agentId)}/photo/block`, { title: blockTitle(block), kind: block.kind, move }, ENGINE_TIMEOUT_MS.slow);
}

/** A person changes how an agent's widgets look, or their order: the engine writes it into its record, as this person (widget-look.md). */
export async function changeWidgets(engine: EngineAccess, agentId: string, change: WidgetChange): Promise<void> {
  await callEngine(engine, 'POST', `/agents/${encodeURIComponent(agentId)}/photo/settings`, change, ENGINE_TIMEOUT_MS.slow);
}

// Each agent's trays (sede-and-trays.md, decision 6): items it leaves for a person to answer in a row.
// The engine's sync projects them from the record; a person answers through answer_tray_item, and the
// sync writes the answer back into the agent's file.

export interface TrayItemRow {
  id: string;
  item_id: string;
  position: number;
  content: Partial<TrayItemContent> | null;
  answer: string | null;
  answer_note: string | null;
  answered_by_name: string | null;
  answered_at: string | null;
  written_back_at: string | null;
}

export interface TrayRow {
  id: string;
  org_id: string;
  agent_id: string;
  name: string;
  title: string;
  explanation: string | null;
  actions: TrayAction[] | null;
  updated_at: string;
  agents: { name: string; ghost: string; appearance?: unknown } | null;
  tray_items: TrayItemRow[];
}

const TRAY_ITEM_COLUMNS = 'id, item_id, position, content, answer, answer_note, answered_by_name, answered_at, written_back_at';

/** One item as the app shows it; a field the database lacks is shown empty, never a crash. Pure. */
export function trayItemFromRow(r: TrayItemRow): TrayItem {
  const c = r.content ?? {};
  return {
    id: r.id,
    itemId: r.item_id,
    content: {
      title: typeof c.title === 'string' ? c.title : r.item_id,
      detail: typeof c.detail === 'string' ? c.detail : null,
      text: typeof c.text === 'string' ? c.text : null,
      link: typeof c.link === 'string' ? c.link : null,
      tags: Array.isArray(c.tags) ? c.tags.filter((t): t is string => typeof t === 'string') : [],
      media: playableMedia(c.media),
    },
    answer:
      r.answer && r.answered_at
        ? { action: r.answer, note: r.answer_note, byName: r.answered_by_name, at: r.answered_at, writtenBack: r.written_back_at !== null }
        : null,
  };
}

/** A tray as the app shows it, with the items its row carries. Pure. */
export function trayFromRow(r: TrayRow): Tray {
  return {
    id: r.id,
    orgId: r.org_id,
    agentId: r.agent_id,
    agent: agentJoined(r.agents),
    name: r.name,
    title: r.title,
    explanation: r.explanation,
    actions: (r.actions ?? []).filter((a) => a && typeof a.id === 'string' && typeof a.label === 'string'),
    items: [...r.tray_items].sort((a, b) => a.position - b.position).map(trayItemFromRow),
    updatedAt: r.updated_at,
  };
}

/**
 * The organisation's trays with items waiting, of the agents this person may talk to (who answers
 * them), each with its waiting items in the file's order: by agent, then by title.
 */
export async function listTrays(client: Db, orgId: string): Promise<Tray[]> {
  // The items come from my_waiting_tray_items, which knows whose answer each tray asks for (the team's, or each
  // person's own), so a view isn't embedded under trays: they are read apart, a page at a time, and grouped here.
  const [{ data, error }, items, levels] = await Promise.all([
    client
      .from('trays')
      .select('id, org_id, agent_id, name, title, explanation, actions, updated_at, agents(name, ghost, appearance)')
      .eq('org_id', orgId),
    waitingTrayItems(client, orgId),
    myAgentLevels(client, orgId),
  ]);
  if (error) throw error;
  return rowsAs<Omit<TrayRow, 'tray_items'>>()(data)
    .filter((r) => levels[r.agent_id] === 'talk')
    .map((r) => trayFromRow({ ...r, tray_items: items.get(r.id) ?? [] }))
    .filter((t) => t.items.length > 0 && t.actions.length >= 2)
    .sort((a, b) => (a.agent?.name ?? '').localeCompare(b.agent?.name ?? '', 'es') || a.title.localeCompare(b.title, 'es'));
}

/** What waits for this person in the organisation's trays, by tray: all of it, past the rows one request gives. */
async function waitingTrayItems(client: Db, orgId: string): Promise<Map<string, TrayItemRow[]>> {
  const byTray = new Map<string, TrayItemRow[]>();
  for (let from = 0; ; from += PAGE) {
    const { data: read, error } = await client
      .from('my_waiting_tray_items')
      .select(`tray_id, ${TRAY_ITEM_COLUMNS}`)
      .eq('org_id', orgId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const data = rowsAs<TrayItemRow & { tray_id: string }>()(read);
    for (const { tray_id, ...item } of data ?? []) byTray.set(tray_id, [...(byTray.get(tray_id) ?? []), item]);
    if ((data ?? []).length < PAGE) return byTray;
  }
}

// Escuchar (escuchar.md): the programmes agents publish, their episodes and where the person is in each.

interface ProgramRow {
  id: string;
  org_id: string;
  agent_id: string;
  name: string;
  description: string | null;
  cover: string | null;
  agents: { name: string; ghost: string; appearance?: unknown } | null;
  episodes: EpisodeRow[];
}

interface EpisodeRow {
  id: string;
  program_id: string;
  number: number;
  title: string;
  published_on: string;
  summary: string;
  audios: unknown;
  script_path: string | null;
  decision_record_id: string | null;
}

const audiosFrom = (raw: unknown): EpisodeAudio[] =>
  (Array.isArray(raw) ? raw : []).flatMap((a) => {
    const x = a as Partial<EpisodeAudio> | null;
    return x && typeof x.path === 'string' && typeof x.lang === 'string' ? [{ lang: x.lang, path: x.path, mediaType: typeof x.mediaType === 'string' ? x.mediaType : 'audio/mpeg', durationMs: typeof x.durationMs === 'number' && x.durationMs > 0 ? x.durationMs : null, sections: sectionsFrom(x.sections) }] : [];
  });

const sectionsFrom = (raw: unknown): EpisodeSection[] =>
  (Array.isArray(raw) ? raw : []).flatMap((s) => {
    const x = s as Partial<EpisodeSection> | null;
    return x && typeof x.name === 'string' && typeof x.startMs === 'number' ? [{ name: x.name, topic: typeof x.topic === 'string' ? x.topic : null, startMs: x.startMs }] : [];
  });

/**
 * The programmes of the agents this person may see, each with its episodes newest first and where the person is in
 * each. A programme with no episode it can play is left out, as the section shows none.
 */
export async function listPrograms(client: Db, orgId: string): Promise<Program[]> {
  const [{ data, error }, mine] = await Promise.all([
    client
      .from('programs')
      .select('id, org_id, agent_id, name, description, cover, agents(name, ghost, appearance), episodes(id, program_id, number, title, published_on, summary, audios, script_path, decision_record_id)')
      .eq('org_id', orgId),
    client.from('episode_progress').select('episode_id, position_ms, heard, lang, duration_ms').eq('org_id', orgId),
  ]);
  if (error) throw error;
  if (mine.error) throw mine.error;
  const progress = new Map<string, EpisodeProgress>(
    (mine.data ?? []).map((r) => [
      r.episode_id,
      { positionMs: r.position_ms, heard: r.heard, lang: r.lang, durationMs: r.duration_ms },
    ]),
  );
  return rowsAs<ProgramRow>()(data)
    .map((r): Program => ({
      id: r.id,
      orgId: r.org_id,
      agentId: r.agent_id,
      agent: agentJoined(r.agents),
      name: r.name,
      description: r.description,
      cover: r.cover ?? null,
      episodes: (r.episodes ?? [])
        .map((e): Episode => ({
          id: e.id,
          programId: e.program_id,
          number: e.number,
          title: e.title,
          publishedOn: e.published_on,
          summary: e.summary,
          audios: audiosFrom(e.audios),
          scriptPath: e.script_path,
          decisionRecordId: e.decision_record_id,
          progress: progress.get(e.id) ?? null,
        }))
        .filter((e) => e.audios.length > 0)
        .sort((a, b) => b.publishedOn.localeCompare(a.publishedOn) || b.number - a.number),
    }))
    .filter((p) => p.episodes.length > 0)
    .sort((a, b) => b.episodes[0]!.publishedOn.localeCompare(a.episodes[0]!.publishedOn) || a.name.localeCompare(b.name, 'es'));
}

/**
 * Where the person is in an episode, saved while it plays, with its length once the player knows it (null keeps the
 * one kept); heard stays heard. The database checks who may.
 */
export async function saveEpisodeProgress(
  client: Db,
  episodeId: string,
  positionMs: number,
  heard: boolean,
  lang: string | null,
  durationMs: number | null,
): Promise<EpisodeProgress> {
  const length = durationMs && durationMs > 0 ? Math.round(durationMs) : null;
  const { data: read, error } = await client
    .rpc('save_episode_progress', { episode: episodeId, position_ms: Math.max(0, Math.round(positionMs)), heard, lang, duration_ms: length })
    .select('position_ms, heard, lang, duration_ms')
    .single();
  if (error) throw error;
  const data = rowAs<{ position_ms: number; heard: boolean; lang: string | null; duration_ms: number | null }>()(read);
  return { positionMs: data.position_ms, heard: data.heard, lang: data.lang, durationMs: data.duration_ms };
}

/** Renames a programme; who may talk to its agent. */
export async function renameProgram(client: Db, programId: string, name: string): Promise<void> {
  const { error } = await client.rpc('rename_program', { program: programId, new_name: name });
  if (error) throw error;
}

/** Gives a programme another of its agent's images (a message of the agent's) as cover; who may talk to its agent. */
export async function setProgramCover(client: Db, programId: string, imageMessageId: string): Promise<void> {
  const { error } = await client.rpc('set_program_cover', { program: programId, image_message: imageMessageId });
  if (error) throw error;
}

/** Deletes an episode; who may talk to its agent. */
export async function deleteEpisode(client: Db, episodeId: string): Promise<void> {
  const { error } = await client.rpc('delete_episode', { episode: episodeId });
  if (error) throw error;
}

interface EpisodeCommentRow {
  id: string;
  episode_id: string;
  author_kind: 'person' | 'agent';
  author_user: string | null;
  author_agent: string | null;
  author_name: string;
  body: string;
  at_ms: number | null;
  lang: string | null;
  parent_id: string | null;
  answers: string | null;
  state: 'working' | 'done' | 'failed';
  created_at: string;
  deleted_at: string | null;
}

const COMMENT_COLUMNS = 'id, episode_id, author_kind, author_user, author_agent, author_name, body, at_ms, lang, parent_id, answers, state, created_at, deleted_at';

const commentFromRow = (r: EpisodeCommentRow): EpisodeComment => ({
  id: r.id,
  episodeId: r.episode_id,
  authorKind: r.author_kind,
  authorId: r.author_kind === 'agent' ? r.author_agent : r.author_user,
  authorName: r.author_name,
  body: r.body,
  atMs: r.at_ms,
  lang: r.lang,
  parentId: r.parent_id,
  answers: r.answers,
  state: r.state,
  createdAt: r.created_at,
  deletedAt: r.deleted_at,
});

/** An episode's comments, its agents' answers and the deleted ones included (commentThreads puts them in order). */
export async function listEpisodeComments(client: Db, episodeId: string): Promise<EpisodeComment[]> {
  const rows: EpisodeComment[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data: read, error } = await client
      .from('episode_comments')
      .select(COMMENT_COLUMNS)
      .eq('episode_id', episodeId)
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const data = rowsAs<EpisodeCommentRow>()(read);
    rows.push(...(data ?? []).map(commentFromRow));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/**
 * Writes a comment, whose id the app makes so a retry writes it once. Returns it with the waiting answers of the
 * agents it tags: with any, call askTaggedAgents.
 */
export async function addEpisodeComment(
  client: Db,
  c: { id: string; episodeId: string; body: string; atMs: number | null; lang: string | null; parentId: string | null },
): Promise<EpisodeComment[]> {
  const { data, error } = await client
    .rpc('add_episode_comment', { comment_id: c.id, episode: c.episodeId, body: c.body, at_ms: c.atMs === null ? null : Math.max(0, Math.round(c.atMs)), lang: c.lang, parent: c.parentId })
    .select(COMMENT_COLUMNS);
  if (error) throw error;
  return (rowsAs<EpisodeCommentRow>()(data) as EpisodeCommentRow[]).map(commentFromRow);
}

/** Takes back the signed-in person's own comment. */
export async function deleteEpisodeComment(client: Db, commentId: string): Promise<void> {
  const { error } = await client.rpc('delete_episode_comment', { comment: commentId });
  if (error) throw error;
}

/** Each new or changed comment of an episode, live, as subscribeToThread: `onLive` runs when it (re)starts, to reload. */
export function subscribeToEpisodeComments(client: Db, episodeId: string, onComment: (c: EpisodeComment) => void, onLive?: () => void): () => void {
  return keepSubscribed(
    client,
    `episode-comments:${episodeId}`,
    [
      {
        type: 'postgres_changes',
        filter: { event: '*', schema: 'public', table: 'episode_comments', filter: `episode_id=eq.${episodeId}` },
        on: (payload) => {
          if (payload.eventType !== 'DELETE') onComment(commentFromRow(payload.new as unknown as EpisodeCommentRow));
        },
      },
    ],
    { onLive },
  ).stop;
}

/** Asks the agents a comment of the signed-in person tags to answer it; resolves when they have. */
export async function askTaggedAgents(engine: EngineAccess, commentId: string): Promise<{ replied: boolean }> {
  return callEngine(engine, 'POST', `/episode-comments/${commentId}/answer`, undefined, ENGINE_TIMEOUT_MS.agentRun);
}

/** The decision an episode ends with, by its file name, if the person may see it: its question, and its id to open it. */
export async function episodeDecision(client: Db, orgId: string, recordId: string): Promise<{ id: string; question: string } | null> {
  const { data, error } = await client.from('decisions').select('id, question').eq('org_id', orgId).eq('record_id', recordId).maybeSingle();
  if (error) throw error;
  return rowAs<{ id: string; question: string }>()(data) ?? null;
}

/** How many items wait in the trays of the agents this person may talk to: the badges' count, without the items. */
export async function countTrayItems(client: Db, orgId: string): Promise<number> {
  const levels = await myAgentLevels(client, orgId);
  const agents = Object.keys(levels).filter((id) => levels[id] === 'talk');
  if (!agents.length) return 0;
  const { count, error } = await client
    .from('my_waiting_tray_items')
    .select('id', { count: 'exact', head: true })
    .eq('org_id', orgId)
    .in('agent_id', agents);
  if (error) throw error;
  return count ?? 0;
}

/** A person's answer to one item: one of its tray's actions, and a note for the agent. The database checks who may. */
export async function answerTrayItem(client: Db, itemId: string, action: string, note?: string): Promise<TrayItem> {
  const { data, error } = await client
    .rpc('answer_tray_item', { item: itemId, action, note: note?.trim() || null })
    .select(TRAY_ITEM_COLUMNS)
    .single();
  if (error) throw error;
  return trayItemFromRow(rowAs<TrayItemRow>()(data));
}

/** Takes back an answer to an item, while the agent does not have it yet. */
export async function unanswerTrayItem(client: Db, itemId: string): Promise<TrayItem> {
  const { data, error } = await client.rpc('unanswer_tray_item', { item: itemId }).select(TRAY_ITEM_COLUMNS).single();
  if (error) throw error;
  return trayItemFromRow(rowAs<TrayItemRow>()(data));
}

type CollectionItemRow = {
  id: string;
  collection_id: string;
  item_id: string;
  stage: string;
  content: Partial<CollectionItemContent> | null;
  moved_to: string | null;
  moved_from: string | null;
  moved_by_name: string | null;
  moved_at: string | null;
  written_back_at: string | null;
};

type CollectionRow = {
  id: string;
  org_id: string;
  agent_id: string;
  name: string;
  title: string;
  explanation: string | null;
  stages: CollectionStage[] | null;
  filters: string[] | null;
  updated_at: string;
};

const COLLECTION_ITEM_COLUMNS = 'id, collection_id, item_id, stage, content, moved_to, moved_from, moved_by_name, moved_at, written_back_at';

/** How many item rows one read asks for: under PostgREST's cap, so a collection of 1,000 reads in pages. */
const COLLECTION_PAGE = 500;

export function collectionItemFromRow(r: CollectionItemRow): CollectionItem {
  const c = r.content ?? {};
  const move = r.moved_to && r.moved_from && r.moved_at ? { from: r.moved_from, to: r.moved_to, byName: r.moved_by_name, at: r.moved_at, writtenBack: r.written_back_at !== null } : null;
  return {
    id: r.id,
    itemId: r.item_id,
    stage: move?.to ?? r.stage,
    content: {
      title: c.title ?? r.item_id,
      detail: c.detail ?? null,
      tags: Array.isArray(c.tags) ? c.tags : [],
      figure: c.figure ?? null,
      link: c.link ?? null,
      data: c.data && typeof c.data === 'object' ? c.data : {},
      moved: c.moved ?? null,
    },
    move,
  };
}

/**
 * One agent's collections, each with every item in the file's order: what its desk draws as a board
 * by stage. By title. Empty when the person may not see the agent.
 */
export async function listCollections(client: Db, agentId: string): Promise<Collection[]> {
  const { data: read, error } = await client
    .from('collections')
    .select('id, org_id, agent_id, name, title, explanation, stages, filters, updated_at')
    .eq('agent_id', agentId);
  if (error) throw error;
  const data = rowsAs<CollectionRow>()(read);
  const rows = (data ?? []).filter((c) => Array.isArray(c.stages) && c.stages.length >= 2);
  if (!rows.length) return [];
  const items: CollectionItemRow[] = [];
  for (let from = 0; ; from += COLLECTION_PAGE) {
    const { data: read, error: e } = await client
      .from('collection_items')
      .select(COLLECTION_ITEM_COLUMNS)
      .eq('agent_id', agentId)
      .order('collection_id')
      .order('position')
      // A tie-break: positions repeat while the sync writes a collection, and pages must not skip or repeat a row.
      .order('id')
      .range(from, from + COLLECTION_PAGE - 1);
  const page = rowsAs<CollectionItemRow>()(read);
    if (e) throw e;
    items.push(...(page ?? []));
    if ((page ?? []).length < COLLECTION_PAGE) break;
  }
  return rows
    .map((c) => {
      const stages = c.stages!;
      const known = new Set(stages.map((s) => s.id));
      return {
        id: c.id,
        orgId: c.org_id,
        agentId: c.agent_id,
        name: c.name,
        title: c.title,
        explanation: c.explanation,
        stages,
        filters: Array.isArray(c.filters) ? c.filters : [],
        // An item whose stage the collection lost shows nowhere until the next sync sets it right.
        items: items.filter((i) => i.collection_id === c.id).map(collectionItemFromRow).filter((i) => known.has(i.stage)),
        updatedAt: c.updated_at,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

/** A person moves an item to another of its collection's stages; back to the file's stage, the move is gone (the undo). */
export async function moveCollectionItem(client: Db, itemId: string, toStage: string): Promise<CollectionItem> {
  const { data, error } = await client.rpc('move_collection_item', { item: itemId, to_stage: toStage }).select(COLLECTION_ITEM_COLUMNS).single();
  if (error) throw error;
  return collectionItemFromRow(rowAs<CollectionItemRow>()(data));
}

// The organisation's plan (roadmap.md): every member reads it; every change goes through the engine, which
// commits it to the record, signed, and projects it before answering.

type PlanMilestoneRow = {
  record_id: string;
  title: string;
  month: string;
  due: string | null;
  explanation: string | null;
  closed: boolean;
  note: string | null;
  proposal: boolean;
  proposed_by: string | null;
  doubt: string | null;
  origin: unknown;
  updated_at: string;
};
type PlanTaskRow = {
  record_id: string;
  title: string;
  state: string;
  owner_kind: string | null;
  owner_name: string | null;
  agent_id: string | null;
  person_id: string | null;
  milestone: string | null;
  due: string | null;
  notes: string | null;
  proposal: boolean;
  proposed_by: string | null;
  doubt: string | null;
  origin: unknown;
  created: string | null;
  done: string | null;
  agent_told_at: string | null;
  updated_at: string;
  source_repo: string | null;
  source_plan: string | null;
  source_stage: string | null;
  code_phase: string | null;
};
const PLAN_MILESTONE_COLUMNS = 'record_id, title, month, due, explanation, closed, note, proposal, proposed_by, doubt, origin, updated_at';
const PLAN_TASK_COLUMNS =
  'record_id, title, state, owner_kind, owner_name, agent_id, person_id, milestone, due, notes, proposal, proposed_by, doubt, origin, created, done, agent_told_at, updated_at, source_repo, source_plan, source_stage, code_phase';
/** PostgREST answers at most this many rows at once (supabase/config.toml, `max_rows`). */
const PLAN_PAGE = 1000;

/** Where it came from, as the sync stored it; a kind this build doesn't know reads as none. */
function planOriginFromRow(v: unknown): PlanOrigin | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!PLAN_ORIGIN_KINDS.includes(o.kind as PlanOrigin['kind'])) return null;
  const str = (x: unknown) => (typeof x === 'string' ? x : null);
  return { kind: o.kind as PlanOrigin['kind'], messageId: str(o.messageId), by: str(o.by), date: str(o.date), card: str(o.card) };
}

export function planMilestoneFromRow(r: PlanMilestoneRow): PlanMilestone {
  return {
    id: r.record_id,
    title: r.title,
    month: r.month,
    due: r.due,
    explanation: r.explanation,
    closed: r.closed,
    note: r.note,
    proposal: r.proposal,
    proposedBy: r.proposed_by,
    doubt: r.doubt,
    origin: planOriginFromRow(r.origin),
    updatedAt: r.updated_at,
  };
}

/** A task's row in the app's words; null for a state or a source stage this build doesn't know (left out, never a crash). */
export function planTaskFromRow(r: PlanTaskRow): PlanTask | null {
  if (!isPlanState(r.state)) return null;
  let source: PlanTaskSource | null = null;
  // The database holds all three or none (`plan_tasks_source`).
  if (r.source_repo !== null) {
    if (!isPlanSourceStage(r.source_stage)) return null;
    source = { repo: r.source_repo, plan: r.source_plan!, stage: r.source_stage };
  }
  const owner: PlanOwner | null =
    r.owner_kind === 'agent' && r.owner_name
      ? { kind: 'agent', agentId: r.agent_id, slug: r.owner_name }
      : r.owner_kind === 'person' && r.owner_name
        ? { kind: 'person', userId: r.person_id, name: r.owner_name }
        : null;
  return {
    id: r.record_id,
    title: r.title,
    state: r.state,
    owner,
    milestone: r.milestone,
    due: r.due,
    notes: r.notes,
    proposal: r.proposal,
    proposedBy: r.proposed_by,
    doubt: r.doubt,
    origin: planOriginFromRow(r.origin),
    created: r.created,
    done: r.done,
    agentToldAt: r.agent_told_at,
    source,
    phase: r.code_phase,
    updatedAt: r.updated_at,
  };
}

/**
 * The organisation's milestones and tasks, proposals included, ordered by id; the board's helpers (plan.ts) arrange
 * them. Only the tasks that are seen, by the database's rule (`mirror_shown`, 20261224200000_plan_sources.sql): a
 * member is held to it by row-level security, the engine's service role by this filter, so people and agents read
 * the same plan.
 */
export async function listPlan(client: Db, orgId: string): Promise<Plan> {
  const all = async <T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
    const out: T[] = [];
    for (;;) {
      const { data, error } = await page(out.length, out.length + PLAN_PAGE - 1);
      if (error) throw error;
      out.push(...(data ?? []));
      if ((data ?? []).length < PLAN_PAGE) return out;
    }
  };
  const [milestoneRows, taskRows] = await Promise.all([
    all((from, to) => client.from('plan_milestones').select(PLAN_MILESTONE_COLUMNS).eq('org_id', orgId).order('record_id').range(from, to)),
    all((from, to) => client.from('plan_tasks').select(PLAN_TASK_COLUMNS).eq('org_id', orgId).eq('mirror_shown', true).order('record_id').range(from, to)),
  ]);
  const milestones = rowsAs<PlanMilestoneRow>()(milestoneRows);
  const tasks = rowsAs<PlanTaskRow>()(taskRows);
  return { milestones: milestones.map(planMilestoneFromRow), tasks: tasks.flatMap((t) => planTaskFromRow(t) ?? []) };
}

/** The most commits and pull requests a task shows. */
const TASK_COMMITS = 50;
const TASK_PULLS = 50;

/**
 * The code linked to one plan of a repo, as the engine stored it (20261225200000_code_evidence.sql): its commits,
 * newest on the branch first, its pull requests, open ones first, and what the source reads and arrives at.
 */
export async function listTaskEvidence(sb: Db, orgId: string, repo: string, plan: string): Promise<CodeEvidence> {
  const [commits, pulls, source] = await Promise.all([
    sb
      .from('code_commits')
      .select('sha, message, pr, committed_at, reached_at')
      .eq('org_id', orgId)
      .eq('repo', repo)
      .contains('plans', [plan])
      .order('seq', { ascending: false })
      .limit(TASK_COMMITS),
    sb
      .from('code_pulls')
      .select('number, title, open')
      .eq('org_id', orgId)
      .eq('repo', repo)
      .contains('plans', [plan])
      .order('open', { ascending: false })
      .order('number', { ascending: false })
      .limit(TASK_PULLS),
    sb.from('plan_sources').select('head_branch, done_env').eq('org_id', orgId).eq('repo', repo).maybeSingle(),
  ]);
  const error = commits.error ?? pulls.error ?? source.error;
  if (error) throw error;
  return {
    commits: (commits.data ?? []).map((c) => ({ sha: c.sha, message: c.message, pr: c.pr, committedAt: c.committed_at, reachedAt: c.reached_at })),
    pulls: pulls.data ?? [],
    branch: source.data?.head_branch ?? null,
    // The column's own default, for a repo that is no source (any more) or that the caller cannot read.
    doneEnv: source.data?.done_env ?? 'beta',
  };
}

const planRoute = (orgId: string, rest: string) => `/orgs/${encodeURIComponent(orgId)}/plan/${rest}`;

/** A person writes a task; its id back. Given to an agent, they must be able to talk to it. */
export async function createPlanTask(engine: EngineAccess, orgId: string, task: NewPlanTask): Promise<{ id: string }> {
  return callEngine(engine, 'POST', planRoute(orgId, 'tasks'), task, ENGINE_TIMEOUT_MS.slow);
}

/** A person changes a task: what is given changes, null takes it away. */
export async function updatePlanTask(engine: EngineAccess, orgId: string, taskId: string, patch: PlanTaskPatch): Promise<void> {
  await callEngine(engine, 'PATCH', planRoute(orgId, `tasks/${encodeURIComponent(taskId)}`), patch, ENGINE_TIMEOUT_MS.slow);
}

export async function deletePlanTask(engine: EngineAccess, orgId: string, taskId: string): Promise<void> {
  await callEngine(engine, 'DELETE', planRoute(orgId, `tasks/${encodeURIComponent(taskId)}`), undefined, ENGINE_TIMEOUT_MS.slow);
}

/** «Guardar N» in «Revisar»: the proposals accepted, with the person's edits, and those discarded, in one change. */
export async function answerPlanProposals(engine: EngineAccess, orgId: string, answer: PlanProposalAnswer): Promise<void> {
  await callEngine(engine, 'POST', planRoute(orgId, 'proposals'), answer, ENGINE_TIMEOUT_MS.slow);
}

export async function createPlanMilestone(engine: EngineAccess, orgId: string, milestone: NewPlanMilestone): Promise<{ id: string }> {
  return callEngine(engine, 'POST', planRoute(orgId, 'milestones'), milestone, ENGINE_TIMEOUT_MS.slow);
}

/** A person changes a milestone; `closed: true` closes it. */
export async function updatePlanMilestone(engine: EngineAccess, orgId: string, milestoneId: string, patch: PlanMilestonePatch): Promise<void> {
  await callEngine(engine, 'PATCH', planRoute(orgId, `milestones/${encodeURIComponent(milestoneId)}`), patch, ENGINE_TIMEOUT_MS.slow);
}

/** A Trello board's JSON export, as downloaded, into proposals for «Revisar». */
export async function importTrelloToPlan(engine: EngineAccess, orgId: string, exportJson: string): Promise<TrelloImportResult> {
  return sendToEngine(engine, 'POST', planRoute(orgId, 'trello'), { type: 'application/json', data: exportJson }, ENGINE_TIMEOUT_MS.upload);
}

/** One agent's finished runs since `since`, newest first, those that say what they did: its page's «Últimamente» (team-board.md). */
export async function listAgentRuns(client: Db, agentId: string, since: Date, limit = 5): Promise<AgentRun[]> {
  const { data, error } = await client
    .from('agent_runs')
    .select(RUN_COLUMNS)
    .eq('agent_id', agentId)
    .eq('state', 'done')
    .not('summary', 'is', null)
    .gte('started_at', since.toISOString())
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return rowsAs<AgentRunRow>()(data).map(agentRunFromRow);
}

/**
 * One agent's last runs that ended, well or badly, newest first: when it last worked, for how long, and how its last
 * few went, on its «Última ejecución» widget (widget-content.md). Only what the person may see (row-level security).
 */
export async function listEndedRuns(client: Db, agentId: string, limit = 7): Promise<AgentRun[]> {
  const { data, error } = await client.from('agent_runs').select(RUN_COLUMNS).eq('agent_id', agentId).in('state', ['done', 'failed']).order('started_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return rowsAs<AgentRunRow>()(data).map(agentRunFromRow);
}

/** How many of the organisation's newest runs `listLatestRuns` reads to find each agent's last. */
export const LATEST_RUNS_SCAN = 300;

/** Whether an agent's words end by saying it had nothing to tell, `SIN NOVEDAD` (in backticks or bold, too). */
export const tellsNothing = (text: string): boolean => /(^|\n)[`*\s]*SIN NOVEDAD[`*.\s]*$/.test(text);

/**
 * Each agent's last finished run that had something to tell, since `since`, newest first: the news on
 * Equipo's cards (empresa-equipo-decision.md, decision 12). One query for the whole organisation, not one
 * per agent; an agent whose last run is older than the `LATEST_RUNS_SCAN` newest has none.
 */
export async function listLatestRuns(client: Db, orgId: string, since: Date): Promise<AgentRun[]> {
  const { data, error } = await client
    .from('agent_runs')
    .select(RUN_COLUMNS)
    .eq('org_id', orgId)
    .eq('state', 'done')
    .eq('noteworthy', true)
    .not('summary', 'is', null)
    .gte('started_at', since.toISOString())
    .order('started_at', { ascending: false })
    .limit(LATEST_RUNS_SCAN);
  if (error) throw error;
  const seen = new Set<string>();
  const latest: AgentRun[] = [];
  for (const row of rowsAs<AgentRunRow>()(data)) {
    if (seen.has(row.agent_id) || tellsNothing(row.summary ?? '')) continue;
    seen.add(row.agent_id);
    latest.push(agentRunFromRow(row));
  }
  return latest;
}

/** How long a run or a reply may say it is under way before we stop believing it: one that died never closes its row. */
export const WORKING_FRESH_MS = 3 * 60 * 60 * 1000;

/**
 * The agents at work right now, by id: a run under way, or a reply in a chat
 * still being written (team-board.md, decision 3). Each list is only what the
 * person may see (row-level security).
 */
export async function listWorkingAgents(client: Db, orgId: string, now = new Date()): Promise<Set<string>> {
  const since = new Date(now.getTime() - WORKING_FRESH_MS).toISOString();
  const [runs, replies] = await Promise.all([
    client.from('agent_runs').select('agent_id').eq('org_id', orgId).eq('state', 'running').gte('started_at', since),
    client
      .from('messages')
      .select('author_agent')
      .eq('org_id', orgId)
      .eq('author_kind', 'agent')
      .eq('state', 'working')
      .gte('created_at', since),
  ]);
  if (runs.error) throw runs.error;
  if (replies.error) throw replies.error;
  const ids = new Set<string>();
  for (const r of runs.data ?? []) ids.add(r.agent_id);
  for (const m of replies.data ?? []) if (m.author_agent) ids.add(m.author_agent);
  return ids;
}

/** What the agents finished on their own since `since`, newest first: «Hecho sin ti» (app-design.md #11). */
export async function listDoneWithoutYou(client: Db, orgId: string, since: Date): Promise<AgentRun[]> {
  const { data, error } = await client
    .from('agent_runs')
    .select(RUN_COLUMNS)
    .eq('org_id', orgId)
    .in('origin', ['schedule', 'routine', 'fill'])
    .eq('state', 'done')
    .gte('started_at', since.toISOString())
    .order('started_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return rowsAs<AgentRunRow>()(data).map(agentRunFromRow);
}
// Routines: what a person asks an agent to do on its own at an hour
// (docs/plans/ongoing/agent-routines.md, supabase/migrations/20261126000000_agent_routines.sql).
// A person sees their own and the team's of the agents they can see; the
// database checks every change (rule 2), and these are the functions both the
// screens and the agents' tool call (rule 6).

export interface RoutineRow {
  id: string;
  org_id: string;
  agent_id: string;
  created_by: string | null;
  title: string;
  instruction: string;
  kind: Routine['kind'];
  weekdays: number[];
  month_day: number | null;
  hour: number;
  minute: number;
  timezone: string;
  paused: boolean;
  paused_reason: Routine['pausedReason'];
  check_in?: string | null;
  duty?: string | null;
  last_fired_at: string;
  created_at: string;
}

export function routineFromRow(r: RoutineRow): Routine {
  return {
    id: r.id,
    orgId: r.org_id,
    agentId: r.agent_id,
    createdBy: r.created_by,
    title: r.title,
    instruction: r.instruction,
    kind: r.kind,
    weekdays: (r.weekdays ?? []) as Weekday[],
    monthDay: r.month_day,
    hour: r.hour,
    minute: r.minute,
    timezone: r.timezone,
    paused: r.paused,
    pausedReason: r.paused_reason ?? null,
    checkIn: isCheckInKey(r.check_in) ? r.check_in : null,
    duty: isTeamDuty(r.duty) ? r.duty : null,
    lastFiredAt: r.last_fired_at,
    createdAt: r.created_at,
  };
}

export const ROUTINE_COLUMNS =
  'id, org_id, agent_id, created_by, title, instruction, kind, weekdays, month_day, hour, minute, timezone, paused, paused_reason, check_in, duty, last_fired_at, created_at';

/** The routines the person sees in an organisation (or with one agent), oldest first. */
export async function listRoutines(client: Db, orgId: string, agentId?: string): Promise<Routine[]> {
  let q = client.from('agent_routines').select(ROUTINE_COLUMNS).eq('org_id', orgId);
  if (agentId) q = q.eq('agent_id', agentId);
  const { data, error } = await q.order('created_at');
  if (error) throw error;
  return rowsAs<RoutineRow>()(data).map(routineFromRow);
}

export interface RoutineInput extends RoutineWhen {
  title: string;
  instruction: string;
}

const whenArgs = (w: RoutineInput) => ({
  title: w.title.trim(),
  instruction: w.instruction.trim(),
  kind: w.kind,
  weekdays: w.kind === 'days' ? [...new Set(w.weekdays)].sort() : [1, 2, 3, 4, 5, 6, 7],
  month_day: w.kind === 'monthly' ? w.monthDay : null,
  hour: w.hour,
  minute: w.minute,
});

/** A new routine with an agent the person may talk to: the team's, as every routine (group-chat-per-agent.md, decision 6). */
export async function createRoutine(client: Db, agentId: string, r: RoutineInput): Promise<Routine> {
  const { data, error } = await client
    .rpc('create_routine', { target_agent: agentId, ...whenArgs(r) })
    .single();
  if (error) throw error;
  return routineFromRow(rowAs<RoutineRow>()(data));
}

/**
 * Turns on one of Dirección's questions (checkIns.ts) in a personal space: a routine of the main
 * agent's with the catalogue's words, at the hour given or the catalogue's.
 */
export async function createCheckIn(client: Db, mainAgentId: string, key: CheckInKey, when?: RoutineWhen): Promise<Routine> {
  const c = checkInOf(key);
  const { data, error } = await client
    .rpc('create_routine', { target_agent: mainAgentId, ...whenArgs({ ...(when ?? c.when), title: c.question, instruction: c.instruction }), check_in: key })
    .single();
  if (error) throw error;
  return routineFromRow(rowAs<RoutineRow>()(data));
}

/** What it does and when; it starts again from now. Its creator or an owner. */
export async function updateRoutine(client: Db, routineId: string, r: RoutineInput): Promise<Routine> {
  const { data, error } = await client
    .rpc('update_routine', { target_routine: routineId, ...whenArgs(r) })
    .single();
  if (error) throw error;
  return routineFromRow(rowAs<RoutineRow>()(data));
}

export async function setRoutinePaused(client: Db, routineId: string, paused: boolean): Promise<Routine> {
  const { data, error } = await client.rpc('set_routine_paused', { target_routine: routineId, paused }).single();
  if (error) throw error;
  return routineFromRow(rowAs<RoutineRow>()(data));
}

export async function deleteRoutine(client: Db, routineId: string): Promise<void> {
  const { error } = await client.rpc('delete_routine', { target_routine: routineId });
  if (error) throw error;
}

// --- Push notifications ---------------------------------------------------------
// The person's own phone, not an organisation's: classified `never` in settings.ts.

export interface DeviceRegistration {
  token: string;
  platform: DevicePlatform;
  /** iPhone only: which APNs gateway the token belongs to. Null on Android. */
  apnsEnvironment: 'production' | 'sandbox' | null;
  bundleId: string;
  /** IANA name (`Europe/Madrid`): the daily push goes out at the person's hour in it (09:00 unless they chose another). */
  timeZone: string;
  /** This app takes a read chat's push away when told; one that can't is never sent a `clear`. */
  clears: boolean;
}

/** This phone receives the signed-in person's pushes (a token another person held moves to them). */
export async function registerDevice(client: Db, d: DeviceRegistration): Promise<void> {
  const { error } = await client.rpc('register_device', {
    token: d.token,
    platform: d.platform,
    apns_environment: d.apnsEnvironment,
    bundle_id: d.bundleId,
    time_zone: d.timeZone,
    clears: d.clears,
  });
  if (error) throw error;
}

/** This phone stops receiving the signed-in person's pushes: on signing out. */
export async function forgetDevice(client: Db, token: string): Promise<void> {
  const { error } = await client.rpc('forget_device', { token });
  if (error) throw error;
}

// Before settings: settings.ts imports this module back, and a test's fake of it reads what is defined by then.
export * from './answerKeys';
export * from './autonomy';
export * from './channels';
export * from './pushSettings';
export * from './questionsADay';
export * from './chatMarks';
export type { RealtimeTrouble } from './realtime';
export * from './chatImport';
export * from './handoffs';
export * from './leaving';
export * from './settings';
export { type Database, type Db, rowAs, rowsAs } from '../db';
export * from './storeRequirements';
export * from './externalParties';
export * from './links';

/** The conversation a card started in, as far as the person may see it (card-screen.md, PR 4). */
export interface CardOriginView {
  threadId: string;
  /** The message that asked it, to open the chat at; the last one shown for an action. */
  messageId: string | null;
  /** The last messages up to it, oldest first. */
  messages: ChatMessage[];
}

/**
 * The last `n` messages of the conversation a card started in, up to the message that asked it. Read through the
 * messages' own policy: null when the person doesn't see that conversation, or the message is gone.
 */
export async function cardOrigin(client: Db, origin: CardOrigin, n = 6): Promise<CardOriginView | null> {
  let threadId: string;
  let upTo: string;
  let messageId: string | null = null;
  if ('messageId' in origin) {
    const { data: read, error } = await client.from('messages').select('thread_id, created_at').eq('id', origin.messageId).maybeSingle();
    if (error) throw error;
    const data = rowAs<{ thread_id: string; created_at: string }>()(read);
    if (!data) return null;
    threadId = data.thread_id;
    upTo = data.created_at;
    messageId = origin.messageId;
  } else {
    threadId = origin.threadId;
    upTo = origin.before;
  }
  const { data: read, error } = await client
    .from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('thread_id', threadId)
    .lte('created_at', upTo)
    .order('created_at', { ascending: false })
    .limit(n);
  if (error) throw error;
  const data = rowsAs<MessageRow>()(read);
  if (!data?.length) return null;
  const messages = data.map(messageFromRow).reverse();
  return { threadId, messageId: messageId ?? messages[messages.length - 1]!.id, messages };
}

/**
 * The message that carries a decision's card, for one opened by a work run: it points at no message (that would wake
 * the agent in the chat instead of starting a run), but the run's message holds it. Null when the person sees none.
 */
export async function decisionMessage(client: Db, orgId: string, decisionId: string): Promise<CardOrigin | null> {
  const { data, error } = await client
    .from('messages')
    .select('id')
    .eq('org_id', orgId)
    .eq('author_kind', 'agent')
    // Said apart too, word for word as the index messages_with_decision has it, or it isn't used.
    .contains('parts', JSON.stringify([{ type: 'decision' }]))
    .contains('parts', JSON.stringify([{ type: 'decision', decisionId }]))
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? { messageId: rowAs<{ id: string }>()(data).id } : null;
}

/**
 * Records one of the catalog's events (usage-data.md): what a person did, never an id or anything written.
 * Throws on failure: the caller decides that something not counted must not stop the screen.
 */
/** Where to install the newest build of the app, when the one with this `runtime` is older; null when it isn't. */
export async function newerAppBuild(client: Db, platform: 'ios' | 'android', runtime: string): Promise<string | null> {
  const { data, error } = await client.rpc('newer_app_build', { on_platform: platform, my_runtime: runtime });
  if (error) throw error;
  return (data as string | null) ?? null;
}

export async function trackEvent<E extends UsageEvent>(client: Db, orgId: string, event: E, attrs: UsageAttrs<E>): Promise<void> {
  const { error } = await client.rpc('track_event', { target_org: orgId, event_name: event, event_attrs: attrs });
  if (error) throw error;
}

/** How an organisation makes images (agent-images.md): the Google Cloud project they are generated in, and how many a day. */
export interface ImageSettings {
  /** Null: none named, so images come from the organisation's OpenAI key if it has one. */
  project: string | null;
  dailyCap: number;
}

/** The default when an owner has named nothing: no project, 20 a day (claim_image_generation's). */
export const DEFAULT_IMAGE_SETTINGS: ImageSettings = { project: null, dailyCap: 20 };

/** The organisation's image settings, or the default. */
export async function getImageSettings(client: Db, orgId: string): Promise<ImageSettings> {
  const { data, error } = await client.from('image_settings').select('project, daily_cap').eq('org_id', orgId).maybeSingle();
  if (error) throw error;
  if (!data) return DEFAULT_IMAGE_SETTINGS;
  const row = data as { project: string | null; daily_cap: number };
  return { project: row.project, dailyCap: row.daily_cap };
}

/** Names the project and the daily cap (set_image_settings). Owners only. */
export async function setImageSettings(client: Db, orgId: string, settings: ImageSettings): Promise<void> {
  const { error } = await client.rpc('set_image_settings', { target_org: orgId, image_project: settings.project, cap: settings.dailyCap });
  if (error) throw error;
}
