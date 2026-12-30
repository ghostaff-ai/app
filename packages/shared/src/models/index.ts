import type { AgentAppearance } from '../appearance';
import type { Block } from '../blocks';
import type { CardMedia } from '../media';
import type { AccountProvider } from '../connectors';
import type { MailboxSettings } from '../mail';
import type { Limits } from '../aiUsage';

// The shapes the app and the sync job share. They mirror the tables in
// supabase/migrations/; a column added there is added here in the same change.

export type MembershipRole = 'owner' | 'member';

/** A company, or a person's own personal space (welcome-and-spaces.md). */
export type OrganizationKind = 'personal' | 'company';

export interface Organization {
  id: string;
  slug: string;
  name: string;
  kind: OrganizationKind;
  /** A company's logo in the bucket `avatars` (orgs/<org>/<file>); its initial while there is none. */
  logoPath?: string | null;
  /** The preview connectors (a bank) this organisation may see and connect; only the service role sets them. */
  previewConnectors?: string[];
}

/** An organisation as the signed-in person sees it: with their role and how they sign. */
export interface MyOrganization extends Organization {
  role: MembershipRole;
  displayName: string;
}

/** One per person, across organisations. */
export interface Profile {
  fullName: string;
  occupation: string | null;
  heardFrom: string | null;
  /** Their photo in the bucket `avatars`; their initials while there is none. */
  avatarPath?: string | null;
}

/** What a new organisation's creator tells us: the light first step of Incorporación. */
export interface NewOrganization {
  name: string;
  website?: string;
  about?: string;
  links?: string[];
}

/** An invitation as the invited person sees it. */
export interface MyInvitation {
  id: string;
  orgId: string;
  orgName: string;
  role: MembershipRole;
  invitedByName: string;
  createdAt: string;
}

/** An organisation's open invitation, as its owners see it. */
export interface PendingInvitation {
  id: string;
  email: string;
  role: MembershipRole;
  invitedByName: string;
  createdAt: string;
}

/**
 * A decision's answer: yes (the agent's pick), no, or `nota`: the person's own words, neither yes nor no (they are its
 * `note`; Álvaro, 2026-12-13). The words are read whole; they never count toward an agent's autonomy.
 */
export type Answer = 'ok' | 'no' | 'nota';

/**
 * How long whoever answered a decision can take it back: the database refuses it after (unanswer_decision), the app
 * stops offering it, and no sync hands the answer to the agent before. undoSeconds.test.ts holds the database to this figure.
 */
export const UNDO_SECONDS = 30;

export interface DecisionAnswer {
  answer: Answer;
  byName: string;
  at: string;
  note: string | null;
  /** Only for a rule answered OK: the wording the person signs. */
  signedText: string | null;
  source: 'record' | 'app';
  /** With options: the id of the one chosen (null for a no given by an app from before options). */
  option: string | null;
  /** Null while an answer given in the app is not yet in the record's file. */
  writtenBackAt: string | null;
}

/** Where a claim comes from; `link` is a URL or a path in the record. */
export interface DecisionSource {
  text: string;
  link?: string;
}

/** One of a decision's options: a short verb phrase, and what happens with it. */
export interface DecisionOption {
  id: string;
  text: string;
  if?: string;
}

/** The agent that asked, when the decision points at one of the organisation's agents. */
export interface DecisionAgent {
  id: string;
  name: string;
  ghost: string;
  /** How it is dressed (agents.appearance); null or left out, it is drawn as its ghost. */
  appearance?: AgentAppearance | null;
}

/**
 * What a decision asks of the person (por-decidir `pide`): a course to choose, an approval, or money. It gives the card
 * its colour and icon. The other looks come from what the card is: a rule, `highStakes`, `toDo`.
 */
export const ASKS_FOR = ['course', 'approval', 'money'] as const;
export type AsksFor = (typeof ASKS_FOR)[number];

export interface Decision {
  id: string;
  orgId: string;
  /** The file name in the record, without `.yaml`. */
  recordId: string;
  sourcePath: string;
  area: string;
  /** `tipo`: the class of decision. Autonomy is earned per kind. */
  kind: string;
  question: string;
  context: string;
  /** The agent that opened it and will act on the answer. */
  proposedBy: string;
  createdOn: string;
  /** Only for `kind === 'regla'`: the wording the agent proposes. */
  ruleProposal: string | null;
  // Optional parts the app lays out in fixed places (por-decidir `recomienda`,
  // `con_si`, `con_no`, `cita`, `fuentes`, `vence`); null or empty when the
  // agent did not write them.
  /** What the agent would do, as a verb: the OK button's label. */
  recommendation: string | null;
  ifYes: string | null;
  ifNo: string | null;
  /** One literal line from the most telling source. */
  quote: string | null;
  sources: DecisionSource[];
  /** `YYYY-MM-DD`: the last day the answer is useful. */
  dueOn: string | null;
  /** 2 or 3 options instead of yes or no; empty for a yes-or-no decision. */
  options: DecisionOption[];
  /** With options: the id of the agent's pick. */
  recommendedOption: string | null;
  /** `importancia: alta`: no swipe, and the pick hidden until the person chooses. */
  highStakes: boolean;
  /**
   * «Pendiente de ti» (agent-pings.md, slice 2): not a choice but something only a person can do, or an open
   * question. One button, `recommendation` its words; answered OK (done) or in words.
   */
  toDo?: boolean;
  /** What it asks of the person, when the agent said. */
  asksFor?: AsksFor | null;
  /** It carries an agent's standing rule: only an owner answers it (agent_mandates, `owner_signs`). */
  ownerSigns?: boolean;
  /** It waits for the reader's next morning: past the questions of their day (services/questionsADay.ts). */
  held?: boolean;
  agent: DecisionAgent | null;
  answer: DecisionAnswer | null;
  closedAt: string | null;
  /** What the agent drew to explain it (por-decidir `bloques`): drawn under the question. Absent or empty when none. */
  blocks?: Block[];
  /** What to watch or look at before answering (por-decidir `medios`). Absent or empty when none. */
  media?: CardMedia[];
  /** The whole explanation (`detalle`), under the first view. */
  detail?: string | null;
  /**
   * Set when the card is not a decision but an action an agent wants to do outside
   * Ghostaff (agent_actions), waiting for this person's OK: «Aprobar» runs it through
   * the engine, as the chat's card does. It is never a row in decisions, so it keeps
   * its conversation's privacy (decision-model.md, PR 3).
   */
  action?: DecisionAction;
  /**
   * Set when the card is a block an agent proposes for its photo (agent_photos.proposal,
   * agent-photo.md PR 3): drawn on the card, «Añadir» or «Ahora no» through the engine.
   */
  proposal?: DecisionProposal;
  /** Where it started, when an agent asked it in a chat (card-screen.md, PR 4). */
  origin?: CardOrigin | null;
}

/** The block behind a proposal's card: whose photo, and what the person saw. */
export interface DecisionProposal {
  agentId: string;
  title: string;
  block: Block;
}

/**
 * Where a card started (card-screen.md, PR 4): the chat message an agent asked it or proposed it in, or, for an
 * action, its conversation up to when it was proposed. Absent for a card from the record or a run.
 */
export type CardOrigin = { messageId: string } | { threadId: string; before: string };

/** The action behind an OK card in the deck, and the conversation it came from. */
export interface DecisionAction {
  id: string;
  threadId: string;
}

export const RULE_KIND = 'regla';

/** The `kind` of an OK card for an agent's action: not a class of decision, so it earns no autonomy. */
export const ACTION_KIND = 'accion';

/** The `kind` of a photo proposal's card: not a class of decision either. */
export const PROPOSAL_KIND = 'foto';

// Connections: an organisation's links to outside accounts (supabase/migrations/
// 20261114000000_connections.sql). Never a key: keys stay in the engine's vault.

export type ConnectionKind = 'ai' | 'account' | 'guided';
/** `claude` is a Claude subscription, signed in through the unmodified Claude Code the engine hosts. */
export type AiProvider = 'anthropic' | 'openai' | 'vertex' | 'claude';
export type ConnectionMethod = 'api_key' | 'cloud_project' | 'oauth' | 'mcp' | 'subscription' | 'guided' | 'imap' | 'psd2' | 'login' | 'mail';

/**
 * One of the organisation's keys or passwords its agents get (org_secrets, docs/plans/ongoing/secrets-from-the-app.md):
 * what a person reads about it. The value lives only in the vault.
 */
export interface OrgSecret {
  id: string;
  orgId: string;
  /** Its name in the vault and in agents.secrets: `correo-info`. */
  name: string;
  /** What a person reads: «Contraseña de info@ordago.club». */
  label: string;
  /** The maker it is for, for its logo; null for a generic key. */
  maker: string | null;
  /** Who stored the live value and when; null while only a member's value waits. */
  storedByName: string | null;
  storedAt: string | null;
  /** When a run last got it. */
  lastUsedAt: string | null;
  /** 'missing' when the last run that needed it did not find its value. */
  status: 'ok' | 'missing';
  /** A member's value waiting for an owner's approval. */
  pendingByName: string | null;
  pendingAt: string | null;
}

/**
 * A bank's connection settings, as the engine writes them (apps/engine/src/banks.ts): when the permission the bank
 * gave ends, and its accounts. The app reads only each account's label («cuenta EUR ···1234»), never more.
 */
export interface BankSettings {
  validUntil: string;
  accounts: { label: string }[];
}

/**
 * A provider read from its mails (MyInvestor; apps/engine/src/myInvestorTools.ts): the connected mailbox (its
 * connection's id) the engine reads them from.
 */
export interface MailSourceSettings {
  mailboxId: string;
}

export interface Connection {
  id: string;
  orgId: string;
  kind: ConnectionKind;
  provider: AiProvider | AccountProvider | string;
  method: ConnectionMethod;
  /** What the app shows to recognise it: a key's last 4 characters, the project, or the account's email. */
  hint: string;
  /** A cloud project's project and region; an account's granted scopes; a guided access's app; a mailbox's server (mail.ts); a bank's accounts (BankSettings); the mailbox a provider is read from (MailSourceSettings); empty for a key. */
  settings: { project?: string; region?: string; scopes?: string[]; app?: string } & Partial<MailboxSettings> & Partial<BankSettings> & Partial<MailSourceSettings>;
  /** The agent a guided access belongs to (it is that agent's own identity in the app); null for every other kind, or once the agent is gone. */
  agentId: string | null;
  status: 'ok' | 'failing';
  /** Why it is failing: out of its limits, no longer accepted (key revoked, signed out), or anything else. */
  statusReason: 'limited' | 'refused' | 'failed' | null;
  checkedAt: string;
  connectedByName: string;
  updatedAt: string;
  /** An AI account's place in the order the engine tries them (1 first); 0 for an outside account. */
  position: number;
  /** The name an owner gave an AI account; null shows the provider's. */
  label: string | null;
  /** A Claude subscription's latest usage limits, as Claude Code reported them. */
  limits: Limits;
  /** When an agent last worked on it. */
  lastUsedAt: string | null;
  /** Whether the agents use an AI account; off, it is only kept. */
  forAgents: boolean;
  /** A monthly credit an Anthropic key carries, lost unused at its renewal (set_ai_credit); null for none. */
  credit?: { usd: number; renewsAt: string } | null;
}

/** What the app sends the engine to connect an AI account. */
export type ConnectAiInput =
  | { orgId: string; provider: 'anthropic' | 'openai'; apiKey: string }
  | { orgId: string; provider: 'vertex'; project: string; region: string };

/**
 * Connecting a Claude subscription, one WebSocket from start to end (the engine
 * runs Claude Code's own sign-in for the owner). What the screen hears:
 * Anthropic's sign-in link, then that the code is being checked, then the
 * connection or a refusal code.
 */
export type ClaudeSessionEvent =
  | { type: 'url'; url: string }
  | { type: 'working' }
  | { type: 'done'; connection: Connection }
  | { type: 'error'; code: string };

/**
 * How a connect by sign-in ended, as the engine sends the person back to the
 * app (`?connected=<provider>&result=<result>`).
 */
export type AccountConnectResult = 'ok' | 'denied' | 'missing_scopes' | 'expired' | 'failed';

/**
 * Whether the person approved a broker's sign-in in the broker's own app (personal-finance.md): `waiting` until they
 * do, `expired` once the broker gave up on it.
 */
export type LoginConfirmResult = 'ok' | 'waiting' | 'expired';

/** EU regions where Vertex AI serves Claude. The first is the default. */
export const VERTEX_EU_REGIONS = ['europe-west1', 'europe-west4'] as const;

// Agents: an organisation's team, by department (supabase/migrations/
// 20261117000000_agents.sql, 20261121100000_agent_runners.sql).

export const DEPARTMENTS = ['direccion', 'finanzas', 'legal', 'producto', 'marketing'] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** Each department's name, as the app shows it and an agent's card says it. */
export const DEPARTMENT_NAMES: Record<Department, string> = {
  direccion: 'Dirección',
  finanzas: 'Finanzas',
  legal: 'Legal',
  producto: 'Producto',
  marketing: 'Marketing',
};

export const AGENT_GHOSTS = ['base', 'secretaria', 'incorporacion', 'finanzas', 'redes', 'productor'] as const;
export type AgentGhost = (typeof AGENT_GHOSTS)[number];

/**
 * Each ghost's job, as the app shows it and as the agent is told it
 * (ghostaff-producto.md, «El equipo de partida»). One place for both. An agent
 * created with a description of its own does that instead (agentJob).
 */
export const AGENT_JOBS: Record<AgentGhost, { label: string; job: string }> = {
  base: { label: 'Agente', job: 'Un agente del equipo.' },
  secretaria: { label: 'Secretaría', job: 'Que no se escape nada: lee el correo y te trae solo lo que necesita de ti.' },
  incorporacion: { label: 'Incorporación', job: 'Monta el registro de la organización con lo que ya tenéis, y guarda lo nuevo que llegue.' },
  finanzas: { label: 'Finanzas', job: 'El libro al día, con un documento detrás de cada euro.' },
  redes: { label: 'Redes', job: 'Hace crecer vuestras redes, aprendiendo qué funciona.' },
  productor: { label: 'Productor', job: 'Convierte encargos y material en bruto en piezas listas para publicar.' },
};

/** The longest description an agent is created with (create_agent checks it too). */
export const AGENT_DESCRIPTION_MAX = 300;

/**
 * The name the main agent is hired under. The SQL repeats it once, in
 * `hire_main_agent`, with a comment pointing here.
 */
export const MAIN_AGENT_NAME = 'Dirección';

/** The main agent's one-line job, by role: any agent drawn as the secretaria ghost keeps the ghost's own line. */
export const MAIN_AGENT_JOB =
  'Lleva tu equipo: conoce toda la empresa y lo que hace cada agente, les encarga trabajo, crea contigo los que necesitas y te cuenta lo que importa.';

/** Which Google Cloud account an agent's runs get: none, the organisation's own, or one no other agent uses. */
export type AgentGoogleAccess = 'off' | 'shared' | 'own';

export interface Agent {
  id: string;
  orgId: string;
  name: string;
  ghost: AgentGhost;
  /**
   * How its ghost is dressed (agents.appearance, ghost-creator.md): the base ghost and the parts it wears. Null when
   * nobody dressed it: it is drawn as its `ghost`, as before. The small pictures stay its `ghost`'s for now.
   */
  appearance: AgentAppearance | null;
  /** The organisation's main agent (one per organisation, never removed): it changes settings and builds the team. A role, not a ghost. */
  isMain: boolean;
  department: Department;
  /** The level a member has on it until an owner chooses one: talk for the main agent, read for the rest. */
  memberDefault: AgentLevel;
  /** How it runs: only in chat, as one of Órdago's jobs while they migrate, or on Ghostaff's own runner. */
  runner: AgentRunner;
  /** Its own one-line job, said when it was created (or Órdago's agents'); without one, its ghost's (agentJob). */
  description: string | null;
  /** When it works on its own (cron, Madrid time), or null when only when asked. */
  schedule: string | null;
  /** The connected accounts (providers) it may use; null for every one the organisation connects. */
  accounts: string[] | null;
  /** On our runner: the organisation's keys it gets, as variable → key name (agents.secrets). Names only, never a value. */
  secrets: Record<string, string>;
  /** On our runner: whether it gets extra runs while the organisation's subscription has spare weekly use (agents.fills_spare). */
  fillsSpare: boolean;
  /** Which Google Cloud account its runs get (agents.google_access): none, the organisation's, or one of its own. */
  googleAccess: AgentGoogleAccess;
  /**
   * The one member it answers to (agents.reports_to): they get what it needs from a person. Null when it answers to an
   * agent instead (reportsToAgent), or when that person left.
   */
  reportsTo: string | null;
  /** The agent it answers to instead, as its helper (agents.reports_to_agent): its boss handles what it needs. Null when it answers to a person. */
  reportsToAgent: string | null;
  createdAt: string;
}

/** The time zone an agent's `schedule` is read in: the engine's tick fires it by this clock. */
export const AGENT_SCHEDULE_TIMEZONE = 'Europe/Madrid';

export const AGENT_RUNNERS = ['chat', 'ordago_job', 'ghostaff'] as const;
export type AgentRunner = (typeof AGENT_RUNNERS)[number];

/** One run of an agent (supabase/migrations/20261121100000_agent_runners.sql): what it did, on its own or when asked. */
export interface AgentRun {
  id: string;
  orgId: string;
  agentId: string;
  /**
   * `routine`: one of the agent's routines started it (agent-routines.md); `fill`: an extra run from spare subscription use;
   * `answer`: a person answered decisions it opened (agent-wake-ups.md); `wake`: a time it asked to be woken at came (agent-wake-ups.md).
   */
  origin: 'person' | 'schedule' | 'routine' | 'fill' | 'answer' | 'wake' | 'event';
  state: 'running' | 'done' | 'failed' | 'skipped';
  summary: string | null;
  /** What happened, in one short sentence the agent wrote for Equipo's card; null when it wrote none. */
  headline: string | null;
  noteworthy: boolean;
  decisionsOpened: number;
  startedAt: string;
  finishedAt: string | null;
}

// Who may use each agent (supabase/migrations/20261118000000_team_chat.sql):
// none doesn't see it, read sees its threads, talk also writes in them. An
// owner always talks.
export const AGENT_LEVELS = ['none', 'read', 'talk'] as const;
export type AgentLevel = (typeof AGENT_LEVELS)[number];

/** One member's level on one agent, as its owners see it. */
/** Someone in an agent's chat: whoever may see the agent, and whether they write («talk») or only read. */
export interface ChatMember {
  userId: string;
  displayName: string;
  role: MembershipRole;
  level: Exclude<AgentLevel, 'none'>;
}

export interface AgentAccess {
  userId: string;
  displayName: string;
  role: MembershipRole;
  level: AgentLevel;
  /** True while the member has the agent's default level, not one an owner chose. */
  isDefault: boolean;
}

export interface NewAgent {
  orgId: string;
  name: string;
  ghost: AgentGhost;
  department: Department;
  /** What it does for this organisation, as its card shows it; without one it has its ghost's line. Up to 300 characters. */
  description?: string | null;
}

// Push notifications (docs/decisions/decision-notifications.md). A device
// belongs to a person, not an organisation.
export type DevicePlatform = 'ios' | 'android';

/**
 * What a push carries besides its title and body: never a message's text, only
 * where a tap goes (`/chat/<agentId>`, `/conversacion/<threadId>`,
 * `/decisiones`, a notice's screen such as `/empresa/conexiones/banco`) and,
 * when it belongs to one, the organisation to open it in.
 */
export interface PushData {
  kind: 'reply' | 'daily' | 'notice';
  orgId?: string;
  route: string;
}

/**
 * The tag an Android notification carries: the organisation, the screen it opens and the conversation, so a newer one
 * of the same three replaces it and the app knows it when it takes a screen's pushes away (readPushTag). Null when
 * the push says no screen.
 */
export function pushTag(data: { orgId?: string; route?: string }, collapseId: string | null): string | null {
  return data.route ? [data.orgId ?? '', data.route, collapseId ?? ''].join('|') : null;
}

/** What a tag made by `pushTag` opens and its conversation, or null when it isn't one. */
export function readPushTag(tag: string): (Pick<PushData, 'orgId' | 'route'> & { collapseId: string }) | null {
  const [orgId, route, ...rest] = tag.split('|');
  if (!route?.startsWith('/') || rest.length === 0) return null;
  const collapseId = rest.join('|');
  return orgId ? { orgId, route, collapseId } : { route, collapseId };
}

// External parties: the people, companies and services an organisation works
// with outside (supabase/migrations/20261126800000_external_parties.sql,
// docs/decisions/external-parties.md). The record's `externos/` is the master.

export const EXTERNAL_KINDS = ['person', 'company', 'service'] as const;
export type ExternalKind = (typeof EXTERNAL_KINDS)[number];

/** Each kind's name, as the app shows it and the record's file says it (`tipo`). */
export const EXTERNAL_KIND_NAMES: Record<ExternalKind, string> = { person: 'Persona', company: 'Empresa', service: 'Servicio' };

export interface ExternalParty {
  id: string;
  orgId: string;
  kind: ExternalKind;
  name: string;
  /** What it does for the organisation: the point of the list. */
  role: string;
  departments: Department[];
  email: string | null;
  phone: string | null;
  website: string | null;
  /** The person who added it or confirmed an agent's proposal. */
  addedByName: string;
  addedAt: string;
  /** The agent that proposed it, when one did. */
  proposedByName: string | null;
  /** Whether a change made in Ghostaff is still on its way to the record. */
  pending: boolean;
}

/** What a person or an agent fills in for one. */
export interface ExternalPartyInput {
  kind: ExternalKind;
  name: string;
  role: string;
  departments: Department[];
  email?: string | null;
  phone?: string | null;
  website?: string | null;
}
