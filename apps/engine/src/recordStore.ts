// The record sync's database side, with the service role (apps/engine only).

import type { SupabaseClient } from '@supabase/supabase-js';
import { applySync, type ExternalSyncRow, markWrittenBack, setDecisionProblems, type SyncAgent } from '@ghostaff/shared/record';
import type { DecisionRow } from '@ghostaff/shared/services';
import { memoryPath, photoForOlderApps, planSourceRoads, type PlanSourceStage, type PlanState, type WidgetSettings } from '@ghostaff/shared';
import { type MemoryPlace, type MemoryStore, placeDir } from './memory';
import { type CodeEvidenceStore, planEvidence, type StoredPull, type StoredRoad } from './codeEvidenceSync';
import type { PlanSourceRow, PlanSourceStore } from './codePlanMirror';
import type { RecordFilesStore } from './recordFiles';
import type { RecordReader } from './recordTools';
import type { RecordAgent } from './recordProvision';
import type { RecordPushStore } from './recordPush';
import type { RecordOrg, RecordSyncStore } from './recordSync';

type TrayRow = {
  id: string;
  agent_id: string;
  name: string;
  sha: string;
  tray_items: Array<{
    id: string;
    item_id: string;
    answer: string;
    answer_note: string | null;
    answered_by: string | null;
    answered_by_name: string | null;
    answered_at: string;
    written_back_at: string | null;
  }>;
};

/** One person's answer in a tray where each person answers (tray_item_answers), with its item. */
type TrayPersonRow = {
  id: string;
  answer: string;
  answer_note: string | null;
  /** Null once their account is deleted. */
  answered_by: string | null;
  answered_by_name: string | null;
  answered_at: string;
  written_back_at: string | null;
  tray_items: { item_id: string; tray_id: string };
};

type CollectionRow = {
  id: string;
  agent_id: string;
  name: string;
  sha: string;
  collection_items: Array<{ id: string; item_id: string; moved_to: string; moved_from: string; moved_by_name: string | null; moved_at: string; written_back_at: string | null }>;
};

type PlanTaskFileRow = {
  record_id: string;
  sha: string;
  owner_kind: 'agent' | 'person' | null;
  owner_name: string | null;
  agent_id: string | null;
  person_id: string | null;
  milestone: string | null;
  card: string | null;
  source_repo: string | null;
  source_plan: string | null;
  source_stage: PlanSourceStage | null;
};

/** Every row a ranged query gives, a page at a time; the query orders by a unique column, so no page skips or repeats one. */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

type OrgRow = { id: string; slug: string; record_host: 'github' | 'ghostaff' | null; record_repo: string | null; github_installation: number | null };
const ORG = 'id, slug, record_host, record_repo, github_installation';

export const toOrg = (r: OrgRow): RecordOrg | null => {
  if (!r.record_repo) return null;
  if (r.record_host === 'github' && r.github_installation) return { id: r.id, slug: r.slug, repo: r.record_repo, host: 'github', installation: Number(r.github_installation) };
  if (r.record_host === 'ghostaff') {
    const org: RecordOrg = { id: r.id, slug: r.slug, repo: r.record_repo, host: 'ghostaff' };
    return r.github_installation ? { ...org, installation: Number(r.github_installation) } : org;
  }
  return null;
};

export function supabaseRecordStore(db: SupabaseClient): RecordSyncStore & RecordPushStore {
  return {
    async orgsWithRecord() {
      const { data, error } = await db.from('organizations').select(ORG).not('record_repo', 'is', null).is('closes_on', null).returns<OrgRow[]>();
      if (error) throw error;
      return (data ?? []).flatMap((r) => toOrg(r) ?? []);
    },
    async orgWithRecord(orgId) {
      const { data, error } = await db.from('organizations').select(ORG).eq('id', orgId).maybeSingle<OrgRow>();
      if (error) throw error;
      return data ? toOrg(data) : null;
    },
    async orgsOfRecord(host, repo) {
      // A repo's name in any case (GitHub's are case-insensitive), and never a pattern: `_` and `%` are themselves.
      const exact = repo.replace(/[\\%_]/g, (c) => `\\${c}`);
      const { data, error } = await db.from('organizations').select(ORG).is('closes_on', null).eq('record_host', host).ilike('record_repo', exact).returns<OrgRow[]>();
      if (error) throw error;
      return (data ?? []).flatMap((r) => toOrg(r) ?? []);
    },
    async givenAnswer(userId, decisionId) {
      const { data, error } = await db
        .from('decisions')
        .select('org_id, answered_at')
        .eq('id', decisionId)
        .eq('answered_by', userId)
        .eq('answer_source', 'app')
        .is('written_back_at', null)
        .is('closed_at', null)
        .maybeSingle<{ org_id: string; answered_at: string }>();
      if (error) throw error;
      return data ? { orgId: data.org_id, answeredAt: data.answered_at } : null;
    },
    async orgsWithoutRecord() {
      const { data, error } = await db
        .from('organizations')
        .select('id, slug, name')
        .is('record_repo', null)
        .is('closes_on', null)
        .returns<Array<{ id: string; slug: string; name: string }>>();
      if (error) throw error;
      return data ?? [];
    },
    async setOwnRecord(orgId, repo) {
      const { data, error } = await db
        .from('organizations')
        .update({ record_host: 'ghostaff', record_repo: repo, record_sync_error: null })
        .eq('id', orgId)
        .is('record_repo', null)
        .select('id');
      if (error) throw error;
      return (data ?? []).length > 0;
    },
    async decisions(orgId) {
      const { data, error } = await db.from('decisions').select('*').eq('org_id', orgId).returns<DecisionRow[]>();
      if (error) throw error;
      return data ?? [];
    },
    async agents(orgId) {
      const { data, error } = await db.from('agents').select('id, slug, name, ghost').eq('org_id', orgId).returns<SyncAgent[]>();
      if (error) throw error;
      return data ?? [];
    },
    apply: (plan) => applySync(db, plan),
    setDecisionProblems: (orgId, problems) => setDecisionProblems(db, orgId, problems),
    markWrittenBack: (ids) => markWrittenBack(db, ids),
    async pointDecision(orgId, recordId, agentId, messageId) {
      const { data, error } = await db
        .from('decisions')
        .update({ agent_id: agentId, origin_message: messageId })
        .eq('org_id', orgId)
        .eq('record_id', recordId)
        .select('id')
        .maybeSingle<{ id: string }>();
      if (error) throw error;
      return data?.id ?? null;
    },
    async instructedAgents(orgId) {
      const { data, error } = await db
        .from('agents')
        .select('id, slug, task, task_in_record, task_unwritten')
        .eq('org_id', orgId)
        .not('slug', 'is', null)
        .returns<Array<{ id: string; slug: string; task: string | null; task_in_record: boolean; task_unwritten: boolean }>>();
      if (error) throw error;
      return (data ?? []).map((r) => ({ id: r.id, slug: r.slug, task: r.task, taskInRecord: r.task_in_record, taskUnwritten: r.task_unwritten }));
    },
    async setInstructions(agentId, change) {
      if (!change.inRecord) {
        const { error } = await db.from('agents').update({ task_in_record: false }).eq('id', agentId);
        if (error) throw error;
        return true;
      }
      // Compared in the database: the text is too long for a filter in the address.
      const { data, error } = await db.rpc('settle_agent_instructions', { target_agent: agentId, was: change.was, from_record: change.task });
      if (error) throw error;
      return data === true;
    },
    async photoShas(orgId) {
      const { data, error } = await db.from('agent_photos').select('agent_id, sha').eq('org_id', orgId).returns<Array<{ agent_id: string; sha: string }>>();
      if (error) throw error;
      return new Map((data ?? []).map((r) => [r.agent_id, r.sha]));
    },
    async setPhoto(p) {
      // The apps from before 2026-12-09 read `blocks` and `proposal`, and crash on a kind they don't know.
      const older = photoForOlderApps(p.blocks, p.proposal);
      const { error } = await db.from('agent_photos').upsert({
        agent_id: p.agentId,
        org_id: p.orgId,
        blocks: older.blocks,
        proposal: older.proposal,
        drawn_blocks: p.blocks,
        drawn_proposal: p.proposal,
        archived: p.archived,
        skipped: p.skipped,
        sha: p.sha,
        error: null,
        updated_at: p.updatedAt,
      });
      if (error) throw error;
    },
    async photoSettings(orgId) {
      const { data, error } = await db
        .from('agent_photos')
        .select('agent_id, settings, settings_sha')
        .eq('org_id', orgId)
        .returns<Array<{ agent_id: string; settings: WidgetSettings; settings_sha: string | null }>>();
      if (error) throw error;
      return new Map((data ?? []).map((r) => [r.agent_id, { settings: r.settings, sha: r.settings_sha }]));
    },
    async setPhotoSettings(agentId, settings, sha) {
      const { error } = await db.from('agent_photos').update({ settings, settings_sha: sha }).eq('agent_id', agentId);
      if (error) throw error;
    },
    async failPhoto(orgId, agentId, sha, why) {
      // The last good blocks stay; a first file that can't be read leaves an empty photo with why.
      const { data, error } = await db.from('agent_photos').update({ sha, error: why }).eq('agent_id', agentId).select('agent_id');
      if (error) throw error;
      if (data?.length) return;
      const { error: e2 } = await db.from('agent_photos').insert({ agent_id: agentId, org_id: orgId, sha, error: why });
      if (e2) throw e2;
    },
    async removePhoto(agentId) {
      const { error } = await db.from('agent_photos').delete().eq('agent_id', agentId);
      if (error) throw error;
    },
    async photoDayShas(orgId) {
      // Read in pages: a year of a few agents is past what one answer brings.
      const out = new Map<string, string>();
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db.from('agent_photo_days').select('agent_id, day, sha').eq('org_id', orgId).order('agent_id').order('day').range(from, from + PAGE - 1);
        if (error) throw error;
        for (const r of data) out.set(`${r.agent_id}/${r.day}`, r.sha);
        if (data.length < PAGE) return out;
      }
    },
    async setPhotoDay(p) {
      const { error } = await db
        .from('agent_photo_days')
        .upsert({ agent_id: p.agentId, org_id: p.orgId, day: p.day, blocks: p.blocks, skipped: p.skipped, sha: p.sha, error: null, updated_at: p.updatedAt });
      if (error) throw error;
    },
    async failPhotoDay(orgId, agentId, day, sha, why) {
      const { error } = await db.from('agent_photo_days').upsert({ agent_id: agentId, org_id: orgId, day, sha, error: why });
      if (error) throw error;
    },
    async removePhotoDay(agentId, day) {
      const { error } = await db.from('agent_photo_days').delete().eq('agent_id', agentId).eq('day', day);
      if (error) throw error;
    },
    async trays(orgId) {
      const { data, error } = await db
        .from('trays')
        .select('id, agent_id, name, sha, tray_items(id, item_id, answer, answer_note, answered_by, answered_by_name, answered_at, written_back_at)')
        .eq('org_id', orgId)
        .not('tray_items.answer', 'is', null)
        .returns<TrayRow[]>();
      if (error) throw error;
      // Each person's answers, in whatever tray: one left in a tray that no longer asks each person is the sync's to drop.
      // A page at a time: a tray of 300 items and four people already passes the 1000 rows a request gives.
      const people = await allRows<TrayPersonRow>((from, to) =>
        db
          .from('tray_item_answers')
          .select('id, answer, answer_note, answered_by, answered_by_name, answered_at, written_back_at, tray_items!inner(item_id, tray_id)')
          .eq('org_id', orgId)
          .order('id')
          .range(from, to),
      );
      return (data ?? []).map((t) => ({
        id: t.id,
        agentId: t.agent_id,
        name: t.name,
        sha: t.sha,
        answers: [
          ...t.tray_items.map((i) => ({
            rowId: i.id,
            itemId: i.item_id,
            action: i.answer,
            note: i.answer_note,
            byName: i.answered_by_name,
            byId: i.answered_by,
            at: i.answered_at,
            writtenBack: i.written_back_at !== null,
            perPerson: false,
          })),
          ...people
            .filter((a) => a.tray_items.tray_id === t.id)
            .map((a) => ({
              rowId: a.id,
              itemId: a.tray_items.item_id,
              action: a.answer,
              note: a.answer_note,
              byName: a.answered_by_name,
              byId: a.answered_by,
              at: a.answered_at,
              writtenBack: a.written_back_at !== null,
              perPerson: true,
            })),
        ],
      }));
    },
    async setTray(t) {
      // The sha last: a projection cut short is read again on the next sync.
      const { data, error } = await db
        .from('trays')
        .upsert(
          {
            org_id: t.orgId,
            agent_id: t.agentId,
            name: t.name,
            title: t.title,
            explanation: t.explanation,
            actions: t.actions,
            skipped: t.skipped,
            each_person: t.perPerson,
            sha: '',
            error: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'agent_id,name' },
        )
        .select('id')
        .single<{ id: string }>();
      if (error) throw error;
      const trayId = data.id;
      // Every row the file no longer has waiting goes: gone from it, or answered in it (the record wins).
      const { data: rows, error: e0 } = await db.from('tray_items').select('id, item_id').eq('tray_id', trayId).returns<Array<{ id: string; item_id: string }>>();
      if (e0) throw e0;
      const waiting = new Set(t.items.map((i) => i.itemId));
      const gone = (rows ?? []).filter((r) => !waiting.has(r.item_id)).map((r) => r.id);
      for (let i = 0; i < gone.length; i += 100) {
        const { error: e1 } = await db.from('tray_items').delete().in('id', gone.slice(i, i + 100));
        if (e1) throw e1;
      }
      // Only the item's own columns: an answer given meanwhile stays.
      for (let i = 0; i < t.items.length; i += 100) {
        const rows = t.items.slice(i, i + 100).map((x) => ({ org_id: t.orgId, tray_id: trayId, agent_id: t.agentId, item_id: x.itemId, position: x.position, content: x.content }));
        const { error: e2 } = await db.from('tray_items').upsert(rows, { onConflict: 'tray_id,item_id' });
        if (e2) throw e2;
      }
      if (t.reopen.length) {
        const { error: e3 } = await db
          .from('tray_items')
          .update({ answer: null, answer_note: null, answered_by: null, answered_by_name: null, answered_at: null, written_back_at: null })
          .eq('tray_id', trayId)
          .in('item_id', t.reopen);
        if (e3) throw e3;
      }
      // Each person's answer the sync drops: the item waits for them again. The items are the tray's rows read above.
      const rowOf = new Map((rows ?? []).map((r) => [r.item_id, r.id]));
      const byItem = new Map<string, string[]>();
      for (const x of t.reopenPerPerson) {
        const row = rowOf.get(x.itemId);
        if (row) byItem.set(row, [...(byItem.get(row) ?? []), x.byId]);
      }
      for (const [row, people] of byItem) {
        const { error: e5 } = await db.from('tray_item_answers').delete().eq('tray_item_id', row).in('answered_by', people);
        if (e5) throw e5;
      }
      const { error: e4 } = await db.from('trays').update({ sha: t.sha }).eq('id', trayId);
      if (e4) throw e4;
    },
    async failTray(trayId, sha, why) {
      const { error } = await db.from('trays').update({ sha, error: why }).eq('id', trayId);
      if (error) throw error;
    },
    async removeTray(trayId) {
      const { error } = await db.from('trays').delete().eq('id', trayId);
      if (error) throw error;
    },
    async markTrayWrittenBack(written) {
      // Only the answer that was written: one taken back since has nothing to mark (the next sync drops the row, the file
      // having it), and one given again since stays pending, so the record wins with no answer marked that it lacks.
      const now = new Date().toISOString();
      for (const w of written) {
        // Each person's answer is its own row, in its own table.
        const { error } = await db
          .from(w.perPerson ? 'tray_item_answers' : 'tray_items')
          .update({ written_back_at: now })
          .eq('id', w.rowId)
          .eq('answered_at', w.at);
        if (error) throw error;
      }
    },
    async collections(orgId) {
      const { data, error } = await db
        .from('collections')
        .select('id, agent_id, name, sha, collection_items(id, item_id, moved_to, moved_from, moved_by_name, moved_at, written_back_at)')
        .eq('org_id', orgId)
        .not('collection_items.moved_to', 'is', null)
        .returns<CollectionRow[]>();
      if (error) throw error;
      return (data ?? []).map((c) => ({
        id: c.id,
        agentId: c.agent_id,
        name: c.name,
        sha: c.sha,
        moves: c.collection_items.map((i) => ({
          rowId: i.id,
          itemId: i.item_id,
          from: i.moved_from,
          to: i.moved_to,
          byName: i.moved_by_name,
          at: i.moved_at,
          writtenBack: i.written_back_at !== null,
        })),
      }));
    },
    async setCollection(c) {
      // The sha last: a projection cut short is read again on the next sync.
      const { data, error } = await db
        .from('collections')
        .upsert(
          {
            org_id: c.orgId,
            agent_id: c.agentId,
            name: c.name,
            title: c.title,
            explanation: c.explanation,
            stages: c.stages,
            filters: c.filters,
            skipped: c.skipped,
            sha: '',
            error: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'agent_id,name' },
        )
        .select('id')
        .single<{ id: string }>();
      if (error) throw error;
      const collectionId = data.id;
      // Every row the file no longer has goes, with any move made on it.
      const kept = new Set(c.items.map((i) => i.itemId));
      const rows: Array<{ id: string; item_id: string }> = [];
      for (let from = 0; ; from += 1000) {
        const { data: page, error: e0 } = await db
          .from('collection_items')
          .select('id, item_id')
          .eq('collection_id', collectionId)
          .order('id')
          .range(from, from + 999)
          .returns<Array<{ id: string; item_id: string }>>();
        if (e0) throw e0;
        rows.push(...(page ?? []));
        if ((page ?? []).length < 1000) break;
      }
      const gone = rows.filter((r) => !kept.has(r.item_id)).map((r) => r.id);
      for (let i = 0; i < gone.length; i += 100) {
        const { error: e1 } = await db.from('collection_items').delete().in('id', gone.slice(i, i + 100));
        if (e1) throw e1;
      }
      // Only the item's own columns, its stage in the file among them: a move made meanwhile stays.
      for (let i = 0; i < c.items.length; i += 100) {
        const batch = c.items
          .slice(i, i + 100)
          .map((x) => ({ org_id: c.orgId, collection_id: collectionId, agent_id: c.agentId, item_id: x.itemId, position: x.position, stage: x.stage, content: x.content }));
        const { error: e2 } = await db.from('collection_items').upsert(batch, { onConflict: 'collection_id,item_id' });
        if (e2) throw e2;
      }
      const { error: e3 } = await db.from('collections').update({ sha: c.sha }).eq('id', collectionId);
      if (e3) throw e3;
    },
    async failCollection(collectionId, sha, why) {
      const { error } = await db.from('collections').update({ sha, error: why }).eq('id', collectionId);
      if (error) throw error;
    },
    async removeCollection(collectionId) {
      const { error } = await db.from('collections').delete().eq('id', collectionId);
      if (error) throw error;
    },
    async markCollectionWrittenBack(written) {
      // In the database, under each row's lock: a move made again, or taken back, while the sync wrote is
      // set against what the file has now (mark_collection_moves_written).
      for (let i = 0; i < written.length; i += 100) {
        const moves = written.slice(i, i + 100).map((w) => ({ row: w.rowId, at: w.at, stage: w.stage }));
        const { error } = await db.rpc('mark_collection_moves_written', { moves });
        if (error) throw error;
      }
    },
    async clearCollectionMoves(moves) {
      for (const m of moves) {
        const { error } = await db
          .from('collection_items')
          .update({ moved_to: null, moved_from: null, moved_by: null, moved_by_name: null, moved_at: null, written_back_at: null })
          .eq('id', m.rowId)
          .eq('moved_at', m.at);
        if (error) throw error;
      }
    },
    async planFiles(orgId) {
      const [milestones, tasks] = await Promise.all([
        allRows<{ record_id: string; sha: string }>((from, to) => db.from('plan_milestones').select('record_id, sha').eq('org_id', orgId).order('record_id').range(from, to)),
        allRows<PlanTaskFileRow>((from, to) =>
          db
            .from('plan_tasks')
            .select('record_id, sha, owner_kind, owner_name, agent_id, person_id, milestone, card:origin->>card, source_repo, source_plan, source_stage')
            .eq('org_id', orgId)
            .order('record_id')
            .range(from, to),
        ),
      ]);
      return {
        milestones: milestones.map((m) => ({ recordId: m.record_id, sha: m.sha })),
        tasks: tasks.map((t) => ({
          recordId: t.record_id,
          sha: t.sha,
          owner: t.owner_kind === 'agent' && t.owner_name ? { kind: 'agent', slug: t.owner_name } : t.owner_kind === 'person' && t.owner_name ? { kind: 'person', name: t.owner_name } : null,
          agentId: t.agent_id,
          personId: t.person_id,
          milestone: t.milestone,
          card: t.card,
          // The database holds all three or none (`plan_tasks_source`).
          source: t.source_repo !== null && t.source_plan !== null && t.source_stage !== null ? { repo: t.source_repo, plan: t.source_plan, stage: t.source_stage } : null,
        })),
      };
    },
    async planMembers(orgId) {
      const { data, error } = await db.from('memberships').select('user_id, display_name').eq('org_id', orgId).returns<Array<{ user_id: string; display_name: string }>>();
      if (error) throw error;
      return (data ?? []).map((m) => ({ userId: m.user_id, name: m.display_name }));
    },
    async applyPlan(orgId, p) {
      const now = new Date().toISOString();
      // The rows whose file went first: a task renamed (`git mv`) still holds its plan of the code until then.
      for (const [table, gone] of [['plan_milestones', p.goneMilestones], ['plan_tasks', p.goneTasks]] as const) {
        for (let i = 0; i < gone.length; i += 100) {
          const { error } = await db.from(table).delete().eq('org_id', orgId).in('record_id', gone.slice(i, i + 100));
          if (error) throw error;
        }
      }
      for (let i = 0; i < p.milestones.length; i += 100) {
        const rows = p.milestones.slice(i, i + 100).map((m) => ({
          org_id: orgId,
          record_id: m.recordId,
          title: m.title,
          month: m.month,
          due: m.due,
          explanation: m.explanation,
          closed: m.closed,
          note: m.note,
          proposal: m.proposal,
          proposed_by: m.proposedBy,
          doubt: m.doubt,
          origin: m.origin,
          sha: m.sha,
          updated_at: now,
        }));
        const { error } = await db.from('plan_milestones').upsert(rows, { onConflict: 'org_id,record_id' });
        if (error) throw error;
      }
      // Every column but `agent_told_at`, which the wake claims and the database clears when the agent changes.
      for (let i = 0; i < p.tasks.length; i += 100) {
        const rows = p.tasks.slice(i, i + 100).map((t) => ({
          org_id: orgId,
          record_id: t.recordId,
          title: t.title,
          state: t.state,
          owner_kind: t.owner?.kind ?? null,
          owner_name: t.owner ? (t.owner.kind === 'agent' ? t.owner.slug : t.owner.name) : null,
          agent_id: t.agentId,
          person_id: t.personId,
          milestone: t.milestone,
          due: t.due,
          notes: t.notes,
          proposal: t.proposal,
          proposed_by: t.proposedBy,
          doubt: t.doubt,
          origin: t.origin,
          created: t.created,
          done: t.done,
          source_repo: t.source?.repo ?? null,
          source_plan: t.source?.plan ?? null,
          source_stage: t.source?.stage ?? null,
          sha: t.sha,
          updated_at: now,
        }));
        const { error } = await db.from('plan_tasks').upsert(rows, { onConflict: 'org_id,record_id' });
        if (error) throw error;
      }
      for (const o of p.owners) {
        const { error } = await db.from('plan_tasks').update({ agent_id: o.agentId, person_id: o.personId, updated_at: now }).eq('org_id', orgId).eq('record_id', o.recordId);
        if (error) throw error;
      }
    },
    async externalParties(orgId) {
      const { data, error } = await db
        .from('external_parties')
        .select('id, path, kind, name, role, departments, email, phone, website, added_by_name, added_at, proposed_by_name, content_hash, pending, updated_at')
        .eq('org_id', orgId)
        .returns<ExternalSyncRow[]>();
      if (error) throw error;
      return data ?? [];
    },
    async applyExternal(orgId, plan) {
      // Every upsert carries the same columns (ExternalUpsert), so one batch writes no NULL over a column.
      if (plan.upserts.length) {
        const { error } = await db.from('external_parties').upsert(plan.upserts, { onConflict: 'org_id,path' });
        if (error) throw error;
      }
      if (plan.deletes.length) {
        const { error } = await db.from('external_parties').delete().eq('org_id', orgId).in('id', plan.deletes);
        if (error) throw error;
      }
    },
    async markExternalWritten(written) {
      for (const w of written) {
        if (w.hash === null) {
          const { error } = await db.from('external_parties').delete().eq('id', w.rowId).eq('pending', 'remove');
          if (error) throw error;
          continue;
        }
        // The file is the row's now, whatever happens next; only a row nobody changed since is done.
        const { error } = await db.from('external_parties').update({ path: w.path, content_hash: w.hash }).eq('id', w.rowId);
        if (error) throw error;
        const { error: done } = await db.from('external_parties').update({ pending: null }).eq('id', w.rowId).eq('updated_at', w.updatedAt);
        if (done) throw done;
      }
    },
    async syncState(orgId, err) {
      const { error } = await db
        .from('organizations')
        .update({ record_synced_at: new Date().toISOString(), record_sync_error: err })
        .eq('id', orgId);
      if (error) throw error;
    },
  };
}

/** The organisation's agents on our runner, the main agent among them whatever its runner, for its record's hook (recordProvision.ts). */
export async function recordAgentsOf(db: SupabaseClient, orgId: string): Promise<RecordAgent[]> {
  const { data, error } = await db
    .from('agents')
    .select('id, slug, is_main, company_paths')
    .eq('org_id', orgId)
    .or('runner.eq.ghostaff,is_main.eq.true')
    .not('slug', 'is', null)
    .returns<{ id: string; slug: string; is_main: boolean; company_paths: string[] | null }[]>();
  if (error) throw error;
  return (data ?? []).map((a) => ({ id: a.id, slug: a.slug, isMain: a.is_main, companyPaths: a.company_paths ?? [] }));
}

type MemoryRow = { path: string; content: string; sha: string; updated_at: string; updated_by: string | null };

/** PostgREST answers at most this many rows at once (supabase/config.toml, `max_rows`). */
const PAGE = 1000;

/** A LIKE pattern for every path under `folder` (ending in `/`), its `%` and `_` taken literally. */
const under = (folder: string) => `${folder.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * Each store of the organisation's memory in the record's copy (`record_files`, memory.ts), with the
 * service role: the Markdown files with text under the store's folder, by their path inside it.
 */
export function supabaseMemoryStore(db: SupabaseClient): MemoryStore {
  const folderOf = (place: MemoryPlace) => `${placeDir(place)}/`;
  /** The store's memory files: under its folder, Markdown, with text. */
  const filesOf = <T>(orgId: string, place: MemoryPlace, columns: string) =>
    db.from('record_files').select(columns).eq('org_id', orgId).like('path', under(folderOf(place))).ilike('path', '%.md').not('content', 'is', null).returns<T[]>();
  /** Its path inside the store, or null for one the memory's tools would not name (memoryPath). */
  const inside = (place: MemoryPlace, path: string) => {
    const rel = path.slice(folderOf(place).length);
    return memoryPath(rel) === rel ? rel : null;
  };
  const fileOf = (place: MemoryPlace, r: MemoryRow) => {
    const path = inside(place, r.path);
    return path === null ? [] : [{ path, content: r.content, sha: r.sha, updatedAt: r.updated_at, updatedBy: r.updated_by }];
  };
  return {
    async memoryIndex(orgId, place) {
      const out: Array<{ path: string; sha: string; updatedAt: string }> = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await filesOf<{ path: string; sha: string; updated_at: string }>(orgId, place, 'path, sha, updated_at')
          .order('path')
          .range(from, from + PAGE - 1);
        if (error) throw error;
        for (const r of data ?? []) {
          const path = inside(place, r.path);
          if (path !== null) out.push({ path, sha: r.sha, updatedAt: r.updated_at });
        }
        if ((data ?? []).length < PAGE) return out;
      }
    },
    async memory(orgId, place, path) {
      const { data, error } = await db
        .from('record_files')
        .select('path, content, sha, updated_at, updated_by')
        .eq('org_id', orgId)
        .eq('path', `${folderOf(place)}${path}`)
        .not('content', 'is', null)
        .maybeSingle<MemoryRow>();
      if (error) throw error;
      return data ? (fileOf(place, data)[0] ?? null) : null;
    },
    async latestMemory(orgId, place, max) {
      const { data, error } = await filesOf<MemoryRow>(orgId, place, 'path, content, sha, updated_at, updated_by')
        .order('updated_at', { ascending: false })
        .order('path')
        .limit(max);
      if (error) throw error;
      return (data ?? []).flatMap((r) => fileOf(place, r));
    },
    async searchMemory(orgId, place, words, max) {
      const { data, error } = await db.rpc('search_record_memory', { target_org: orgId, folder: folderOf(place), words, max });
      if (error) throw error;
      return ((data ?? []) as Array<{ path: string; content: string; updated_at: string }>).map((r) => ({ path: r.path, content: r.content, updatedAt: r.updated_at }));
    },
    async saveMemory(orgId, place, files) {
      if (!files.length) return;
      const now = new Date().toISOString();
      const { error } = await db.from('record_files').upsert(
        files.map((f) => ({
          org_id: orgId,
          path: `${folderOf(place)}${f.path}`,
          content: f.content,
          sha: f.sha,
          size: Buffer.byteLength(f.content, 'utf8'),
          updated_by: f.updatedBy,
          updated_at: now,
        })),
        { onConflict: 'org_id,path' },
      );
      if (error) throw error;
    },
    async forgetMemory(orgId, place, path) {
      const { error } = await db.from('record_files').delete().eq('org_id', orgId).eq('path', `${folderOf(place)}${path}`);
      if (error) throw error;
    },
  };
}

/** The record's copy (`record_files`, recordFiles.ts) as the sync fills it, with the service role. */
export function supabaseRecordFiles(db: SupabaseClient): RecordFilesStore {
  return {
    async syncedHead(orgId) {
      const { data, error } = await db.from('organizations').select('record_head').eq('id', orgId).maybeSingle<{ record_head: string | null }>();
      if (error) throw error;
      return data?.record_head ?? null;
    },
    async setSyncedHead(orgId, sha) {
      const { error } = await db.from('organizations').update({ record_head: sha }).eq('id', orgId);
      if (error) throw error;
    },
    async recordIndex(orgId) {
      const out = new Map<string, string>();
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from('record_files')
          .select('path, sha')
          .eq('org_id', orgId)
          .order('path')
          .range(from, from + PAGE - 1)
          .returns<Array<{ path: string; sha: string }>>();
        if (error) throw error;
        for (const r of data ?? []) out.set(r.path, r.sha);
        if ((data ?? []).length < PAGE) return out;
      }
    },
    async saveRecordFiles(orgId, files) {
      if (!files.length) return;
      const now = new Date().toISOString();
      const { error } = await db.from('record_files').upsert(
        files.map((f) => ({ org_id: orgId, path: f.path, content: f.content, sha: f.sha, size: f.size, updated_by: f.updatedBy, updated_at: now })),
        { onConflict: 'org_id,path' },
      );
      if (error) throw error;
    },
    async removeRecordFiles(orgId, paths) {
      // `in` lists quote a value with a comma or a parenthesis but not one with a double quote or a
      // backslash: those go one by one.
      const odd = paths.filter((p) => /["\\]/.test(p));
      const plain = paths.filter((p) => !/["\\]/.test(p));
      for (let i = 0; i < plain.length; i += 50) {
        const { error } = await db.from('record_files').delete().eq('org_id', orgId).in('path', plain.slice(i, i + 50));
        if (error) throw error;
      }
      for (const p of odd) {
        const { error } = await db.from('record_files').delete().eq('org_id', orgId).eq('path', p);
        if (error) throw error;
      }
    },
  };
}

/** The record's copy as a chat turn reads it (recordTools.ts), with the service role, one organisation at a time. */
export function supabaseRecordReader(db: SupabaseClient): RecordReader {
  return {
    async listFolder(orgId, folder, max) {
      const { data, error } = await db.rpc('list_record_folder', { target_org: orgId, folder, max_rows: max });
      if (error) throw error;
      return ((data ?? []) as Array<{ name: string; is_folder: boolean; files: number; size: number | string; updated_at: string; has_text: boolean }>).map((r) => ({
        name: r.name,
        folder: r.is_folder,
        files: r.files,
        size: Number(r.size),
        updatedAt: r.updated_at,
        hasText: r.has_text,
      }));
    },
    async readFile(orgId, path) {
      const { data, error } = await db
        .from('record_files')
        .select('content, size, updated_at')
        .eq('org_id', orgId)
        .eq('path', path)
        .maybeSingle<{ content: string | null; size: number | string; updated_at: string }>();
      if (error) throw error;
      return data ? { content: data.content, size: Number(data.size), updatedAt: data.updated_at } : null;
    },
    async search(orgId, needle, folder, max) {
      const { data, error } = await db.rpc('search_record_files', { target_org: orgId, needle, folder, max });
      if (error) throw error;
      return ((data ?? []) as Array<{ path: string; line_no: number; line: string }>).map((r) => ({ path: r.path, lineNo: r.line_no, line: r.line }));
    },
    async existing(orgId, paths) {
      if (!paths.length) return [];
      const { data, error } = await db.from('record_files').select('path').eq('org_id', orgId).in('path', paths);
      if (error) throw error;
      return ((data ?? []) as Array<{ path: string }>).map((r) => r.path);
    },
  };
}

type PlanSourceDbRow = {
  org_id: string;
  repo: string;
  plans_dir: string;
  shown: boolean;
  head_sha: string | null;
  branch: string | null;
  roads: unknown;
  done_env: string;
  evidence_failures: number;
  evidence_failed_at: string | null;
  head_branch: string | null;
  walk_stuck_sha: string | null;
  walk_stuck_failures: number;
  mirror_failures: number;
  mirror_failed_at: string | null;
};

/** The code repos whose plans the organisations' plans mirror (codePlanMirror.ts); a closing organisation's are left out. */
export function supabasePlanSourceStore(db: SupabaseClient): PlanSourceStore {
  return {
    async sources() {
      const rows = await allRows<PlanSourceDbRow>((from, to) =>
        db
          .from('plan_sources')
          .select(
            'org_id, repo, plans_dir, shown, head_sha, branch, roads, done_env, evidence_failures, evidence_failed_at, head_branch, walk_stuck_sha, walk_stuck_failures, mirror_failures, mirror_failed_at, organizations!inner(closes_on)',
          )
          .is('organizations.closes_on', null)
          .order('org_id')
          .order('repo')
          .range(from, to),
      );
      return rows.map((r): PlanSourceRow => {
        // Not set is not «no roads», and neither is one refused: the source's evidence is not read at all, and the
        // sync says why (codeEvidenceSync.ts).
        const read = r.roads === null ? null : planSourceRoads(r.roads);
        const refused = read?.refused ?? [];
        return {
          orgId: r.org_id,
          repo: r.repo,
          plansDir: r.plans_dir,
          shown: r.shown,
          headSha: r.head_sha,
          branch: r.branch,
          roads: read && !refused.length ? read.roads : null,
          roadsRefused: refused,
          doneEnv: r.done_env,
          evidenceFailures: r.evidence_failures,
          evidenceFailedAt: r.evidence_failed_at,
          headBranch: r.head_branch,
          walkStuckSha: r.walk_stuck_sha,
          walkStuckFailures: r.walk_stuck_failures,
          mirrorFailures: r.mirror_failures,
          mirrorFailedAt: r.mirror_failed_at,
        };
      });
    },
    async mirrored(orgId, repo, headSha) {
      const { error } = await db.from('plan_sources').update({ head_sha: headSha, mirrored_at: new Date().toISOString() }).eq('org_id', orgId).eq('repo', repo);
      if (error) throw error;
    },
    async saveMirrorFailures(orgId, repo, failures, failedAt) {
      const { error } = await db.from('plan_sources').update({ mirror_failures: failures, mirror_failed_at: failedAt }).eq('org_id', orgId).eq('repo', repo);
      if (error) throw error;
    },
  };
}

type CodePullDbRow = { number: number; title: string; head_sha: string; plans: string[]; open: boolean; updated_at: string };
type CodeRoadDbRow = {
  road: string;
  sha: string | null;
  seq: number | null;
  run_id: number | null;
  run_at: string | null;
  judged_at: string | null;
  failures: number;
  failed_at: string | null;
};

/** A source's code evidence (codeEvidenceSync.ts): its commits, pull requests and roads, which only the engine writes. */
export function supabaseCodeEvidenceStore(db: SupabaseClient): CodeEvidenceStore {
  const IN = 100;
  const pullFromRow = (p: CodePullDbRow): StoredPull => ({ number: p.number, title: p.title, headSha: p.head_sha, plans: p.plans, open: p.open, updatedAt: p.updated_at });
  return {
    async knownShas(orgId, repo, shas) {
      const out = new Map<string, number>();
      for (let i = 0; i < shas.length; i += IN) {
        const { data, error } = await db
          .from('code_commits')
          .select('sha, seq')
          .eq('org_id', orgId)
          .eq('repo', repo)
          .in('sha', shas.slice(i, i + IN))
          .returns<Array<{ sha: string; seq: number }>>();
        if (error) throw error;
        for (const r of data ?? []) out.set(r.sha, Number(r.seq));
      }
      return out;
    },
    async lastSeq(orgId, repo) {
      const { data, error } = await db
        .from('code_commits')
        .select('seq')
        .eq('org_id', orgId)
        .eq('repo', repo)
        .order('seq', { ascending: false })
        .limit(1)
        .maybeSingle<{ seq: number }>();
      if (error) throw error;
      return data ? Number(data.seq) : null;
    },
    async mirroredRows(orgId, repo) {
      const rows = await allRows<{ record_id: string; title: string; state: PlanState; done: string | null; source_plan: string; source_stage: PlanSourceStage }>((from, to) =>
        db
          .from('plan_tasks')
          .select('record_id, title, state, done, source_plan, source_stage')
          .eq('org_id', orgId)
          .eq('source_repo', repo)
          .order('record_id')
          .range(from, to),
      );
      return rows.map((t) => ({ id: t.record_id, source: { repo, plan: t.source_plan, stage: t.source_stage }, state: t.state, title: t.title, done: t.done }));
    },
    async addCommits(orgId, repo, branch, rows) {
      // First: a task's phase names the branch (code_phase), and gives none while it is null.
      const source = await db.from('plan_sources').update({ head_branch: branch }).eq('org_id', orgId).eq('repo', repo);
      if (source.error) throw source.error;
      const { error } = await db.from('code_commits').insert(
        rows.map((c) => ({
          org_id: orgId,
          repo,
          sha: c.sha,
          seq: c.seq,
          committed_at: c.committedAt,
          author: c.author,
          message: c.message,
          pr: c.pr,
          plans: c.plans,
          paths: c.paths,
          reached_at: c.reachedAt,
        })),
      );
      if (error) throw error;
    },
    async pulls(orgId, repo) {
      const rows = await allRows<CodePullDbRow>((from, to) =>
        db
          .from('code_pulls')
          .select('number, title, head_sha, plans, open, updated_at')
          .eq('org_id', orgId)
          .eq('repo', repo)
          .eq('open', true)
          .order('number')
          .range(from, to),
      );
      return rows.map(pullFromRow);
    },
    async savePulls(orgId, repo, rows) {
      const { error } = await db.from('code_pulls').upsert(
        rows.map((p) => ({ org_id: orgId, repo, number: p.number, title: p.title, head_sha: p.headSha, plans: p.plans, open: p.open, updated_at: p.updatedAt })),
        { onConflict: 'org_id,repo,number' },
      );
      if (error) throw error;
    },
    async pending(orgId, repo) {
      const rows = await allRows<{ sha: string; seq: number; paths: string[] | null }>((from, to) =>
        db.from('code_commits').select('sha, seq, paths').eq('org_id', orgId).eq('repo', repo).is('reached_at', null).order('seq').range(from, to),
      );
      return rows.map((r) => ({ sha: r.sha, seq: Number(r.seq), paths: r.paths }));
    },
    async roads(orgId, repo) {
      const { data, error } = await db
        .from('code_roads')
        .select('road, sha, seq, run_id, run_at, judged_at, failures, failed_at')
        .eq('org_id', orgId)
        .eq('repo', repo)
        .order('road')
        .returns<CodeRoadDbRow[]>();
      if (error) throw error;
      return (data ?? []).map(
        (r): StoredRoad => ({
          road: r.road,
          // The database holds all four or none (`code_roads_proved`).
          proved: r.sha !== null && r.seq !== null && r.run_id !== null && r.run_at !== null ? { sha: r.sha, seq: Number(r.seq), runId: Number(r.run_id), runAt: r.run_at } : null,
          judgedAt: r.judged_at,
          failures: r.failures,
          failedAt: r.failed_at,
        }),
      );
    },
    async saveRoad(orgId, repo, road) {
      const { error } = await db
        .from('code_roads')
        .upsert(
          {
            org_id: orgId,
            repo,
            road: road.road,
            sha: road.proved?.sha ?? null,
            seq: road.proved?.seq ?? null,
            run_id: road.proved?.runId ?? null,
            run_at: road.proved?.runAt ?? null,
            judged_at: road.judgedAt,
            failures: road.failures,
            failed_at: road.failedAt,
          },
          { onConflict: 'org_id,repo,road' },
        );
      if (error) throw error;
    },
    async reached(orgId, repo, shas, at) {
      for (let i = 0; i < shas.length; i += IN) {
        const { error } = await db
          .from('code_commits')
          .update({ reached_at: at })
          .eq('org_id', orgId)
          .eq('repo', repo)
          .in('sha', shas.slice(i, i + IN))
          .is('reached_at', null);
        if (error) throw error;
      }
    },
    async saveFailures(orgId, repo, failures, failedAt) {
      const { error } = await db.from('plan_sources').update({ evidence_failures: failures, evidence_failed_at: failedAt }).eq('org_id', orgId).eq('repo', repo);
      if (error) throw error;
    },
    async restart(orgId, repo) {
      // The roads first: a restart that stops half-way never leaves a road's old proof over the new walk's commits.
      for (const table of ['code_roads', 'code_commits']) {
        const { error } = await db.from(table).delete().eq('org_id', orgId).eq('repo', repo);
        if (error) throw error;
      }
      // Last: should a delete above fail, the next tick still finds the old branch, and starts again.
      const { error } = await db.from('plan_sources').update({ head_branch: null, walk_stuck_sha: null, walk_stuck_failures: 0 }).eq('org_id', orgId).eq('repo', repo);
      if (error) throw error;
    },
    async saveStuck(orgId, repo, sha, failures) {
      const { error } = await db.from('plan_sources').update({ walk_stuck_sha: sha, walk_stuck_failures: failures }).eq('org_id', orgId).eq('repo', repo);
      if (error) throw error;
    },
    async evidence(orgId, repo) {
      // Only the linked: a commit or pull request with no plan says nothing of any.
      const commits = await allRows<{ plans: string[]; seq: number; committed_at: string; reached_at: string | null }>((from, to) =>
        db.from('code_commits').select('plans, seq, committed_at, reached_at').eq('org_id', orgId).eq('repo', repo).neq('plans', '{}').order('seq').range(from, to),
      );
      const pulls = await allRows<Pick<CodePullDbRow, 'plans' | 'open'>>((from, to) =>
        db.from('code_pulls').select('plans, open').eq('org_id', orgId).eq('repo', repo).eq('open', true).neq('plans', '{}').order('number').range(from, to),
      );
      return planEvidence(
        commits.map((c) => ({ plans: c.plans, seq: Number(c.seq), committedAt: c.committed_at, reachedAt: c.reached_at })),
        pulls,
      );
    },
  };
}
