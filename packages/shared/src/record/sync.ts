import {
  asksForOf,
  DECISIONS_DIR,
  DONE_LABEL,
  fromMadridMinute,
  madridMinute,
  readDecision,
  type RecordAnswer,
  type RecordDecision,
} from './porDecidir';
import { readDecisionBlocks } from './decisionBlocks';
import { decisionProblems } from './decisionGuide';
import { readDecisionMedia } from './media';
import type { Block } from '../blocks';
import { type Answer, type AsksFor, UNDO_SECONDS } from '../models';
import { CONTEXT_SHOWN } from '../decisionFace';
import type { CardMedia } from '../media';
import type { Db } from '../db';
import type { DecisionRow } from '../services';

// What one sync of an organisation's `por-decidir/` has to do, worked out
// without touching the database or the files, so it can be tested. The record
// is the source of truth: a file's content always wins over the row, except
// that an answer given in the app is kept until it has been written back.

/** How old an answer is before a sync writes it back: past the undo by what the engine's and the database's clocks may differ. */
export const HAND_OVER_SECONDS = UNDO_SECONDS + 2;

export interface RecordFile {
  id: string;
  yaml: string;
}

/** The columns the sync job writes for a decision that is in the record. */
export interface DecisionUpsert {
  org_id: string;
  record_id: string;
  source_path: string;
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
  sources: { text: string; link?: string }[];
  due_on: string | null;
  options: { id: string; text: string; if?: string }[];
  recommended_option: string | null;
  high_stakes: boolean;
  /** `pendiente`: something only a person can do, one button (agent-pings.md, slice 2). */
  to_do: boolean;
  /** `pide`: what it asks of the person; null when it doesn't say, or says something this version doesn't know. */
  asks_for: AsksFor | null;
  /** What the agent drew (`bloques`), as the app draws it; null when none can be drawn. */
  blocks: Block[] | null;
  /** What to watch or look at (`medios`), as the app plays it; null when none can be. */
  media: CardMedia[] | null;
  /** The explanation under the first view (`detalle`). */
  detail: string | null;
  agent_id: string | null;
  source_commit: string | null;
  synced_at: string;
  closed_at: null;
  // Present only when the file carries an answer.
  answer?: Answer;
  answer_option?: string | null;
  answered_by_name?: string;
  answered_at?: string;
  answer_note?: string | null;
  answer_text?: string | null;
  answer_source?: 'record';
  written_back_at?: string;
}

/** A file's `bloques` as the row keeps them: what can be drawn, or null. */
function drawn(bloques: unknown[] | undefined): Block[] | null {
  const { blocks } = readDecisionBlocks(bloques);
  return blocks.length ? blocks : null;
}

/** A file's `medios` as the row keeps them: what can be played, or null. */
function played(medios: unknown[] | undefined): CardMedia[] | null {
  const { media } = readDecisionMedia(medios);
  return media.length ? media : null;
}

/** An organisation's agent, as the sync matches a file's `propone` to it. */
export interface SyncAgent {
  id: string;
  slug: string | null;
  name: string;
  ghost: string;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

/**
 * The agent a file's `propone` names (decision-model.md, decision 4): by its slug, then by its
 * name, then by its ghost when only one agent has it. Null when none, or more than one, fits.
 * Not by its ghost with `named`: a ghost is only how an agent looks.
 */
export function matchAgent(propone: string, agents: SyncAgent[], named = false): string | null {
  const p = fold(propone);
  for (const key of [(a: SyncAgent) => a.slug ?? '', (a: SyncAgent) => a.name, ...(named ? [] : [(a: SyncAgent) => a.ghost])]) {
    const hits = agents.filter((a) => fold(key(a)) === p);
    if (hits.length === 1) return hits[0]!.id;
    if (hits.length > 1) return null;
  }
  return null;
}

export interface WriteBack {
  recordId: string;
  rowId: string;
  answer: RecordAnswer;
}

/** What an agent has to fix in a decision it wrote. */
export interface DecisionProblem {
  recordId: string;
  agentId: string;
  reason: string;
}


const unreadable = (error: string) => `no se puede leer, así que nadie la ve: ${error}`;

/** What a decision that reads still gets wrong. */
const readableProblems = (d: RecordDecision, context?: number) => [
  ...decisionProblems(d, context),
  ...readDecisionMedia(d.medios).skipped.map((s) => `no se ve uno de sus \`medios\`: ${s.reason}`),
];

/**
 * Why a waiting decision file would not reach a person as it is, in planSync's
 * words: one that does not read is dropped whole. Empty for a good one. For our
 * runner, to let the agent fix its decisions before its run ends.
 */
export function decisionFileProblems(id: string, yaml: string): string[] {
  let d: RecordDecision;
  try {
    d = readDecision(id, yaml);
  } catch (e) {
    return [unreadable(e instanceof Error ? e.message : String(e))];
  }
  return readableProblems(d);
}
/** Who wrote a file that isn't valid YAML, as far as its `propone` line says. */
const proponeOf = (yaml: string): string | null => /^propone:[ \t]*["']?([^"'#\n]+?)["']?[ \t]*(?:#.*)?$/m.exec(yaml)?.[1] ?? null;

export interface SyncPlan {
  upserts: DecisionUpsert[];
  /** Row ids whose file is gone: the agent acted and deleted it. */
  close: string[];
  /** Answers given in the app that the record does not have yet, once they can no longer be taken back. */
  writeBacks: WriteBack[];
  /** Files that could not be read; skipped, the rest still syncs. */
  invalid: { id: string; error: string }[];
  /**
   * What is wrong with an agent's own open decisions: a file that can't be read, which nobody sees, or one that breaks
   * the guide (decisionGuide.ts). Its next run is told (the engine's unreadFiles.ts).
   */
  problems: DecisionProblem[];
  /** An app answer and a different record answer for the same decision; the record's is kept. */
  conflicts: { recordId: string; app: string; record: string }[];
}

export function planSync(args: {
  orgId: string;
  files: RecordFile[];
  existing: DecisionRow[];
  /** The organisation's agents, to point each decision at the one that asked. */
  agents?: SyncAgent[];
  commit: string | null;
  now: Date;
}): SyncPlan {
  const { orgId, files, existing, commit, now, agents = [] } = args;
  const syncedAt = now.toISOString();
  const byRecordId = new Map(existing.map((r) => [r.record_id, r]));
  const plan: SyncPlan = { upserts: [], close: [], writeBacks: [], invalid: [], problems: [], conflicts: [] };
  const problem = (recordId: string, propone: string | null, reason: string) => {
    const agentId = propone && matchAgent(propone, agents);
    if (agentId) plan.problems.push({ recordId, agentId, reason: reason.split('\n')[0]!.slice(0, 500) });
  };
  const seen = new Set<string>();

  for (const f of files) {
    let d: RecordDecision;
    try {
      d = readDecision(f.id, f.yaml);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      plan.invalid.push({ id: f.id, error });
      problem(f.id, proponeOf(f.yaml), unreadable(error));
      // Do not close a row just because its file is malformed for a moment.
      seen.add(f.id);
      continue;
    }
    seen.add(d.id);
    const row = byRecordId.get(d.id);
    // Only while it waits: an answered one is the agent's to act on and delete.
    if (!d.respuesta && !row?.answer) {
      const broken = readableProblems(d, CONTEXT_SHOWN);
      if (broken.length) problem(d.id, d.propone, broken.join('; '));
    }

    const pick = d.opciones?.find((o) => o.id === d.recomienda);
    const up: DecisionUpsert = {
      org_id: orgId,
      record_id: d.id,
      source_path: `${DECISIONS_DIR}/${d.id}.yaml`,
      area: d.area,
      kind: d.tipo,
      question: d.pregunta,
      context: d.contexto,
      proposed_by: d.propone,
      created_on: d.creada.slice(0, 10),
      rule_proposal: d.regla?.propuesta ?? null,
      // With options, the pick's words: what an app from before options puts on its OK button.
      recommendation: pick ? pick.texto : (d.recomienda ?? (d.pendiente ? DONE_LABEL : null)),
      if_yes: d.con_si ?? null,
      if_no: d.con_no ?? null,
      quote: d.cita ?? null,
      sources: (d.fuentes ?? []).map((f) => (f.enlace ? { text: f.texto, link: f.enlace } : { text: f.texto })),
      due_on: d.vence ?? null,
      options: (d.opciones ?? []).map((o) => (o.con ? { id: o.id, text: o.texto, if: o.con } : { id: o.id, text: o.texto })),
      recommended_option: pick ? pick.id : null,
      high_stakes: d.importancia === 'alta',
      to_do: d.pendiente === true,
      asks_for: asksForOf(d.pide),
      blocks: drawn(d.bloques),
      media: played(d.medios),
      detail: d.detalle ?? null,
      // A decision asked from the chat is pointed at its agent when opened; keep that when the name does not match.
      // One a removed agent left to the owners is taken up only by an agent with its name: whoever sees that one sees it.
      agent_id: matchAgent(d.propone, agents, row?.owners_only ?? false) ?? row?.agent_id ?? null,
      source_commit: commit,
      synced_at: syncedAt,
      closed_at: null,
    };

    if (d.respuesta) {
      const appPending = row?.answer && row.answer_source === 'app' && !row.written_back_at;
      if (appPending && row?.answer !== d.respuesta.decision) {
        plan.conflicts.push({ recordId: d.id, app: row?.answer ?? '', record: d.respuesta.decision });
      }
      Object.assign(up, {
        answer: d.respuesta.decision,
        answer_option: d.respuesta.opcion ?? (pick && d.respuesta.decision === 'ok' ? pick.id : null),
        answered_by_name: d.respuesta.por,
        answered_at: fromMadridMinute(d.respuesta.fecha),
        answer_note: d.respuesta.nota ?? null,
        answer_text: d.respuesta.texto ?? null,
        answer_source: 'record',
        written_back_at: syncedAt,
      } satisfies Partial<DecisionUpsert>);
    } else if (row?.answer && row.answer_source === 'app' && row.answered_at && now.getTime() - Date.parse(row.answered_at) >= HAND_OVER_SECONDS * 1000) {
      plan.writeBacks.push({
        recordId: d.id,
        rowId: row.id,
        answer: {
          decision: row.answer,
          por: row.answered_by_name ?? '',
          fecha: madridMinute(new Date(row.answered_at)),
          ...(row.answer_note ? { nota: row.answer_note } : {}),
          ...(row.answer_text ? { texto: row.answer_text } : {}),
          ...(row.answer_option && pick ? { opcion: row.answer_option } : {}),
        },
      });
    }
    plan.upserts.push(up);
  }

  for (const r of existing) {
    if (!seen.has(r.record_id) && !r.closed_at) plan.close.push(r.id);
  }
  return plan;
}

/**
 * Writes a plan's rows: what the record holds, and the rows whose file is
 * gone closed. Write-backs are the caller's (into a checkout, or a commit
 * through GitHub's API); `markWrittenBack` records one once it is in the record.
 */
export async function applySync(db: Db, plan: SyncPlan, now: Date = new Date()): Promise<void> {
  // Two batches, each with the same columns: in a mixed batch PostgREST would
  // write NULL into the answer columns of the rows that do not carry one, and
  // wipe an app answer that has not been written back yet.
  const withAnswer = plan.upserts.filter((u) => u.answer);
  const withoutAnswer = plan.upserts.filter((u) => !u.answer);
  for (const batch of [withAnswer, withoutAnswer]) {
    if (!batch.length) continue;
    const { error } = await db.from('decisions').upsert(batch, { onConflict: 'org_id,record_id' });
    if (error) throw error;
  }
  if (plan.close.length) {
    const { error } = await db.from('decisions').update({ closed_at: now.toISOString() }).in('id', plan.close);
    if (error) throw error;
  }
}

/** What each agent has to fix in its decisions, replacing what the last sync said (`decision_problems`). */
export async function setDecisionProblems(db: Db, orgId: string, problems: DecisionProblem[]): Promise<void> {
  if (problems.length) {
    const rows = problems.map((p) => ({ org_id: orgId, record_id: p.recordId, agent_id: p.agentId, reason: p.reason }));
    const { error } = await db.from('decision_problems').upsert(rows, { onConflict: 'org_id,record_id' });
    if (error) throw error;
  }
  let gone = db.from('decision_problems').delete().eq('org_id', orgId);
  // Record ids are lower case, digits and hyphens (validateRecordId), so they need no quoting.
  if (problems.length) gone = gone.not('record_id', 'in', `(${problems.map((p) => p.recordId).join(',')})`);
  const { error } = await gone;
  if (error) throw error;
}

export async function markWrittenBack(db: Db, rowIds: string[], now: Date = new Date()): Promise<void> {
  if (!rowIds.length) return;
  const { error } = await db.from('decisions').update({ written_back_at: now.toISOString() }).in('id', rowIds);
  if (error) throw error;
}

/** One line per thing worth saying about a sync, for a log. */
export function describeSync(org: string, plan: SyncPlan, writtenBack: string[]): string {
  return [
    `${org}: ${plan.upserts.length} in the record, ${plan.close.length} closed`,
    writtenBack.length ? `${writtenBack.length} app answers written back: ${writtenBack.join(', ')}` : null,
    ...plan.invalid.map((i) => `skipped ${i.id}: ${i.error}`),
    ...plan.conflicts.map((c) => `conflict on ${c.recordId}: app said ${c.app}, record says ${c.record}; kept the record's`),
  ]
    .filter(Boolean)
    .join('\n');
}
