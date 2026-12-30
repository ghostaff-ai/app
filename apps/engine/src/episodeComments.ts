// A comment on an episode tags an agent, and it answers there (docs/decisions/escuchar.md, decision 8). As a mention in
// General (generalMentions.ts), the comment is passed on to the agent's own chat, where it has everything it works
// with, and the database writes the short version of its answer under the comment
// (20261223970000_episode_comments.sql). What is passed says which episode, where its script is, the moment and what
// was said in the thread, so the agent knows what they talk about.

import type { EpisodeSection, ForwardPart, MessagePart, SaidBeforePart } from '@ghostaff/shared';
import { type Db, rowAs, rowsAs } from '@ghostaff/shared/services';
import { answerWaiting, type ChatDeps } from './chat';
import { Refusal } from './connections';
import { linksIn } from './links';
import { log, nameOnly } from './log';
import { READ_TOOL } from './recordTools';

/** A comment that tags agents, with what they need to know to answer it. */
export interface TaggedComment {
  id: string;
  orgId: string;
  /** Null once they are gone: nobody asks any more. */
  authorId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
  /** The moment it is about; an answer's, the one of the comment it hangs from. */
  atMs: number | null;
  episode: {
    program: string;
    number: number;
    title: string;
    summary: string;
    publishedOn: string;
    scriptPath: string | null;
    /** The sections of the audio the comment's moment is in. */
    sections: EpisodeSection[];
  };
  /** The comment it hangs from and what was answered before it, oldest first. */
  thread: { authorName: string; person: boolean; body: string }[];
  /** The answers its tagged agents still owe. */
  waiting: { id: string; agentId: string; passed: boolean }[];
}

export interface EpisodeCommentStore {
  /** The comment, or null when it is gone. */
  comment(id: string): Promise<TaggedComment | null>;
  /** Passes it on to the agent of the waiting answer; null when it already was. */
  pass(waitingId: string, parts: MessagePart[]): Promise<string | null>;
  /** The comments whose agents still owe an answer after a minute. */
  overdue(): Promise<string[]>;
}

const clockOf = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** What the agent is passed: the episode and the thread, then the comment as its author wrote it. */
export function commentParts(c: TaggedComment): MessagePart[] {
  const e = c.episode;
  const name = `«${e.program}», episodio ${e.number}`;
  const section = c.atMs === null ? null : (e.sections.filter((s) => s.startMs <= c.atMs!).at(-1) ?? null);
  const lines = [
    `El episodio: «${e.title}» (${e.publishedOn}). ${e.summary}`,
    e.scriptPath ? `Su guion está en el registro, en ${e.scriptPath}: léelo con ${READ_TOOL} si tienes esa herramienta antes de contestar sobre lo que se dice en él.` : '',
    c.atMs === null ? '' : `El comentario es sobre el minuto ${clockOf(c.atMs)}${section ? `, en la sección «${section.name}»${section.topic ? ` (${section.topic})` : ''}` : ''}.`,
    ...c.thread.map((t) => `${t.authorName}: ${t.body}`),
  ];
  // What people linked in the thread it may open; an agent's answer may repeat what a page told it (links.ts).
  const links = linksIn(c.thread.filter((t) => t.person).map((t) => t.body));
  const said: SaidBeforePart = { type: 'said_before', where: 'episode', from: `los comentarios de ${name}`, text: lines.filter(Boolean).join('\n'), ...(links.length ? { links } : {}) };
  const forward: ForwardPart = { type: 'forward', messageId: c.id, authorName: c.authorName, kind: 'text', text: c.body, from: `los comentarios de ${name}`, at: c.createdAt };
  return [said, forward];
}

/** Passes the comment on to each agent that owes it an answer, and has them answer in their chats. */
async function answerComment(deps: ChatDeps, store: EpisodeCommentStore, c: TaggedComment, caller?: { userId: string; accessToken?: string }): Promise<{ replied: boolean }> {
  const parts = commentParts(c);
  const answers = await Promise.allSettled(
    c.waiting.map(async (w) => {
      // One passed on by a request that died is in the agent's chat already: it only has to be answered.
      if (!w.passed) await store.pass(w.id, parts);
      const chat = await deps.chat.thread(await deps.chat.agentChat(w.agentId));
      if (!chat) throw new Error('the agent has no chat');
      return answerWaiting(deps, chat, caller);
    }),
  );
  const failed = answers.find((a) => a.status === 'rejected');
  if (failed) throw failed.reason;
  return { replied: c.waiting.length > 0 };
}

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/** The app, right after its person's comment. Only its author asks: the agents answer with their rights. */
export async function answerEpisodeComment(deps: ChatDeps, store: EpisodeCommentStore, userId: string, commentId: unknown, accessToken?: string): Promise<{ replied: boolean }> {
  if (!isUuid(commentId)) throw new Refusal(400, 'bad_request', 'comment must be a uuid');
  const c = await store.comment(commentId);
  if (!c || c.authorId !== userId) throw new Refusal(404, 'not_found', 'comment not found');
  return answerComment(deps, store, c, { userId, accessToken });
}

/** The tick's: what the app never asked for, or was cut short. How many it went over. Never throws for one comment. */
export async function answerOverdueComments(deps: ChatDeps, store: EpisodeCommentStore): Promise<number> {
  let gone = 0;
  for (const id of await store.overdue()) {
    try {
      const c = await store.comment(id);
      if (!c?.authorId) continue;
      await answerComment(deps, store, c);
      gone += 1;
    } catch (e) {
      log.error('engine.episodes.comment.answer.failed', { commentId: id, error: nameOnly(e) });
    }
  }
  return gone;
}

interface CommentRow {
  id: string;
  org_id: string;
  episode_id: string;
  author_kind: 'person' | 'agent';
  author_user: string | null;
  author_name: string;
  body: string;
  at_ms: number | null;
  lang: string | null;
  parent_id: string | null;
  created_at: string;
  deleted_at: string | null;
}

interface EpisodeRow {
  number: number;
  title: string;
  summary: string;
  published_on: string;
  script_path: string | null;
  audios: { lang: string; sections?: EpisodeSection[] }[];
  programs: { name: string };
}

export function supabaseEpisodeCommentStore(admin: Db): EpisodeCommentStore {
  const COLUMNS = 'id, org_id, episode_id, author_kind, author_user, author_name, body, at_ms, lang, parent_id, created_at, deleted_at';
  return {
    async comment(id) {
      const { data, error } = await admin.from('episode_comments').select(COLUMNS).eq('id', id).eq('author_kind', 'person').maybeSingle();
      if (error) throw error;
      const c = rowAs<CommentRow>()(data);
      if (!c) return null;
      const [episode, waiting, root, answers] = await Promise.all([
        admin
          .from('episodes')
          .select('number, title, summary, published_on, script_path, audios, programs(name)')
          .eq('id', c.episode_id)
          .single(),
        admin.from('episode_comments').select('id, author_agent, passed').eq('answers', id).eq('state', 'working'),
        // Read apart from the answers, so that a long thread doesn't lose what it is about.
        c.parent_id ? admin.from('episode_comments').select(COLUMNS).eq('id', c.parent_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        c.parent_id
          ? admin
              .from('episode_comments')
              .select(COLUMNS)
              .eq('parent_id', c.parent_id)
              .eq('state', 'done')
              .is('deleted_at', null)
              .lt('created_at', c.created_at)
              .order('created_at', { ascending: false })
              .limit(12)
          : Promise.resolve({ data: [], error: null }),
      ]);
      for (const r of [episode, waiting, root, answers]) if (r.error) throw r.error;
      const e = rowAs<EpisodeRow>()(episode.data!);
      const parent = root.data ? rowAs<CommentRow>()(root.data) : null;
      const about = parent ?? c;
      const thread = [...(parent && !parent.deleted_at ? [parent] : []), ...rowsAs<CommentRow>()(answers.data).reverse()];
      return {
        id: c.id,
        orgId: c.org_id,
        authorId: c.author_user,
        authorName: c.author_name,
        body: c.body,
        createdAt: c.created_at,
        atMs: about.at_ms,
        episode: {
          program: e.programs.name,
          number: e.number,
          title: e.title,
          summary: e.summary,
          publishedOn: e.published_on,
          scriptPath: e.script_path,
          sections: e.audios.find((a) => a.lang === about.lang)?.sections ?? [],
        },
        thread: thread.map((t) => ({ authorName: t.author_name, person: t.author_kind === 'person', body: t.body })),
        waiting: rowsAs<{ id: string; author_agent: string | null; passed: string | null }>()(waiting.data).flatMap((w) => (w.author_agent ? [{ id: w.id, agentId: w.author_agent, passed: w.passed !== null }] : [])),
      };
    },
    async pass(waitingId, parts) {
      const { data, error } = await admin.rpc('pass_comment_to_agent', { waiting: waitingId, passed_parts: parts });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
    async overdue() {
      const { data, error } = await admin.rpc('episode_comments_waiting');
      if (error) throw error;
      return (data as string[] | null) ?? [];
    },
  };
}
