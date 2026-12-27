// What of an organisation's tables goes in its export (export.ts, docs/plans/ongoing/leave-and-export.md, slice 2),
// and what stays out with the reason. test/export.db.test.ts holds the two lists against the database, so a new table
// fails until someone says which it is, and no column that could be a credential goes out unnoticed.

export interface ExportTable {
  schema?: 'health';
  /** What its rows are read in the order of. One column that never repeats in an organisation, or several. */
  key: string[];
  /** Columns left out: credentials, or paths only the engine can open. */
  without?: string[];
}

const byId: ExportTable = { key: ['id'] };

export const EXPORTED: Record<string, ExportTable> = {
  account_asks: byId,
  agent_access: { key: ['agent_id', 'user_id'] },
  agent_actions: byId,
  agent_autonomy: { key: ['agent_id', 'kind'] },
  agent_avisos: byId,
  agent_cloud_accounts: { key: ['agent_id'] },
  agent_drafts: byId,
  agent_mandates: { key: ['decision_id'] },
  agent_photos: { key: ['agent_id'] },
  agent_routines: byId,
  agent_runs: { key: ['id'], without: ['nonce_hash', 'transcript_path', 'resume_path'] },
  agents: byId,
  ai_usage: byId,
  answer_keys: { key: ['id'], without: ['key_hash'] },
  answers: byId,
  cloud_accounts: { key: ['org_id'] },
  code_commits: { key: ['repo', 'sha'] },
  code_pulls: { key: ['repo', 'number'] },
  code_roads: { key: ['repo', 'road'] },
  collection_items: byId,
  collections: byId,
  connections: byId,
  connector_requests: byId,
  conversation_summaries: { key: ['thread_id', 'agent_id'] },
  decisions: byId,
  episode_comments: byId,
  episodes: byId,
  external_parties: byId,
  general_digests: { key: ['day'] },
  guides: byId,
  image_generations: byId,
  image_settings: { key: ['org_id'] },
  invitations: byId,
  leads: byId,
  memberships: { key: ['user_id'] },
  // Who was in it, while it closes: then it has no memberships.
  closing_members: { key: ['user_id'] },
  message_reactions: { key: ['message_id', 'user_id'] },
  messages: byId,
  metrics: { schema: 'health', key: ['id'] },
  org_secrets: byId,
  outside_avisos: byId,
  outside_events: byId,
  outside_tool_calls: byId,
  plan_milestones: byId,
  plan_sources: { key: ['repo'] },
  plan_tasks: byId,
  programs: byId,
  record_questions: byId,
  records: { schema: 'health', key: ['id'] },
  sources: { schema: 'health', key: ['id'] },
  space_interviews: { key: ['org_id'] },
  threads: byId,
  tray_item_answers: byId,
  tray_items: byId,
  trays: byId,
  ways_in: { key: ['way'] },
};

export const LEFT_OUT: Record<string, string> = {
  action_snoozes: 'what one person put off on their own phone',
  ai_limit_readings: 'the engine’s readings of an AI account’s limits',
  asked_questions: 'which cards one person was already shown',
  browser_handoffs: 'the engine’s bookkeeping of a browser lent for minutes',
  chat_marks: 'what one person pinned for themselves',
  connection_attempts: 'a sign-in under way, with its verifier',
  connection_exits: 'the engine’s queue of accounts to disconnect',
  connection_secret_orphans: 'the engine’s queue of secrets to delete',
  decision_problems: 'the sync’s complaints about a file that is exported as it is',
  decision_snoozes: 'what one person put off on their own phone',
  emulator_machines: 'the engine’s bookkeeping of its machines',
  episode_progress: 'how far one person has listened',
  export_links: 'the links to this export',
  organisation_closings: 'the slip of its deletion, written once nobody can export it',
  guided_secret_orphans: 'the engine’s queue of secrets to delete',
  message_reports: 'what a person told Ghostaff of an agent’s message: an owner would learn who complained',
  lesson_reviews: 'the engine’s queue; what was learnt is in the record',
  memories: 'a view of the record, exported whole under registro/',
  my_waiting_tray_items: 'a view of tray_items, exported',
  product_events: 'Ghostaff’s own measure of its use, by code and not by name',
  push_follows: 'one person’s notifications',
  push_mutes: 'one person’s notifications',
  push_outbox: 'notices already sent to phones; what they said is in the chats',
  record_files: 'a copy of the record, exported whole under registro/',
  refresh_leases: 'the engine’s locks',
  stray_jobs: 'the engine’s list of jobs nobody knows',
  thread_reads: 'what one person has read',
};

/** Tables with no organisation in their rows: a person's, or Ghostaff's. The organisation's own row goes out on its own (export.ts). */
export const NOT_ITS: Record<string, string> = {
  ai_consents: 'a person’s own permission',
  account_closings: 'a person’s, whose account is being deleted',
  app_builds: 'our own builds of the app',
  channel_link_codes: 'a person’s, to link their WhatsApp',
  channel_links: 'a person’s',
  channel_messages: 'ids WhatsApp and Instagram already delivered',
  device_tokens: 'a person’s phones',
  ghost_parts: 'our catalogue',
  organizations: 'goes out as datos/organizations.json',
  profiles: 'a person’s',
  push_preferences: 'a person’s',
  usage_exports: 'Ghostaff’s own bookkeeping',
};
