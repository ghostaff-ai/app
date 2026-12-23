import type { ChatMessage } from '@ghostaff/shared';
import { describe, expect, it, vi } from 'vitest';
import type { ChatDeps } from '../src/chat';
import { bodyOf } from '../src/context';
import { answerEpisodeComment, answerOverdueComments, commentParts, type EpisodeCommentStore, type TaggedComment } from '../src/episodeComments';
import { shortLineFor } from '../src/generalMentions';
import { givenIn } from '../src/links';
import { COMMENT_LINE, SHORT_LINE } from '../src/ping';

// A comment on an episode that tags an agent (escuchar.md, decision 8): passed on to its chat and answered there.

const ANA = '00000000-0000-0000-0000-00000000000a';
const ID = '60000000-0000-0000-0000-000000000001';
const comment = (p: Partial<TaggedComment> = {}): TaggedComment => ({
  id: ID, orgId: 'o', authorId: ANA, authorName: 'Ana', body: '¿De dónde sale? @Productor', createdAt: '2026-12-22T10:00:00Z', atMs: 252_000,
  episode: {
    program: 'La Mesa', number: 7, title: 'La ley', summary: 'La semana.', publishedOn: '2026-12-21', scriptPath: 'podcast/7.md',
    sections: [{ name: 'La mesa', topic: null, startMs: 0 }, { name: 'Lo que se movió', topic: 'La 0.51', startMs: 221_000 }, { name: 'El envite', topic: null, startMs: 500_000 }],
  },
  thread: [{ authorName: 'Jaime', person: true, body: 'Vaya subida' }],
  waiting: [{ id: 'w1', agentId: 'prod', passed: false }],
  ...p,
});
const message = (parts: ChatMessage['parts']): ChatMessage => ({ id: 'm', threadId: 't', authorKind: 'person', authorUserId: ANA, authorAgentId: null, authorName: 'Ana', parts, state: 'done', steps: [], createdAt: '2026-12-22T10:00:00Z' });

/** A chat with nothing waiting in it: that it is asked is what counts here (chat.test.ts covers how it answers). */
function setup(c: TaggedComment | null) {
  const recentMessages = vi.fn(async () => [message([{ type: 'text', text: 'x' }]), { ...message([]), id: 'r', authorKind: 'agent' as const, authorUserId: null, authorAgentId: 'prod', replyTo: 'm' }]);
  const agent = { id: 'prod', orgId: 'o', name: 'Productor', ghost: 'base', department: 'marketing' };
  const chat = {
    agentChat: async (id: string) => `chat-${id}`,
    thread: async (id: string) => ({ id, orgId: 'o', agentId: 'prod', title: 'Productor' }),
    agent: async () => agent, orgAgents: async () => [agent], memberNames: async () => ['Ana'],
    org: async () => ({ name: 'O', kind: 'company', previewConnectors: [] }),
    recentMessages, threadLevelFor: async () => 'talk', levelFor: async () => 'talk',
  };
  const store = { comment: vi.fn(async () => c), pass: vi.fn(async () => 'm1'), overdue: vi.fn(async () => ['gone', ID]) } satisfies EpisodeCommentStore;
  return { deps: { chat, toolsFor: async () => ({ specs: [], accounts: [], stepFor: () => ({ label: '' }), writes: () => false, actionFor: () => '', run: async () => ({ content: '', isError: false }) }) } as unknown as ChatDeps, store, recentMessages };
}

describe('what the agent is passed', () => {
  it('says the episode, its script, the section and minute, the thread and the comment', () => {
    const read = bodyOf(message(commentParts(comment())));
    for (const said of ['«La Mesa», episodio 7', '«La ley»', 'podcast/7.md', '4:12', '«Lo que se movió» (La 0.51)', 'Jaime: Vaya subida', '¿De dónde sale? @Productor']) expect(read).toContain(said);
  });
  it('leaves out the minute and the script when there is none', () => {
    const c = comment({ atMs: null });
    const read = bodyOf(message(commentParts({ ...c, episode: { ...c.episode, scriptPath: null } })));
    expect(read).not.toContain('minuto');
    expect(read).not.toContain('guion');
  });
  it('lets it open what people linked in the thread, not what an agent did', () => {
    const thread = [{ authorName: 'Jaime', person: true, body: 'Mirad https://a.test/x' }, { authorName: 'Productor', person: false, body: 'https://b.test/y' }];
    expect(givenIn(message(commentParts(comment({ thread }))))).toContain('https://a.test/x');
    expect(givenIn(message(commentParts(comment({ thread })))).join(' ')).not.toContain('b.test');
  });
  it('asks for the short version a comment shows, and General for its own', () => {
    expect(shortLineFor([message(commentParts(comment()))])).toBe(COMMENT_LINE);
    expect(shortLineFor([message([{ type: 'said_before', from: 'General', text: '' }])])).toBe(SHORT_LINE);
    expect(shortLineFor([message([{ type: 'text', text: 'hola' }])])).toBeNull();
  });
});

describe('answering it', () => {
  it('passes it on to each agent that owes an answer and asks its chat', async () => {
    const { deps, store, recentMessages } = setup(comment());
    expect(await answerEpisodeComment(deps, store, ANA, ID)).toEqual({ replied: true });
    expect(store.pass).toHaveBeenCalledWith('w1', commentParts(comment()));
    expect(recentMessages).toHaveBeenCalledWith('chat-prod', expect.any(Number));
  });
  it('one passed on already is only asked for', async () => {
    const { deps, store, recentMessages } = setup(comment({ waiting: [{ id: 'w1', agentId: 'prod', passed: true }] }));
    await answerEpisodeComment(deps, store, ANA, ID);
    expect(store.pass).not.toHaveBeenCalled();
    expect(recentMessages).toHaveBeenCalled();
  });
  it('is only for its author, and for a comment there is', async () => {
    const other = setup(comment());
    await expect(answerEpisodeComment(other.deps, other.store, 'beto', ID)).rejects.toMatchObject({ status: 404 });
    const none = setup(null);
    await expect(answerEpisodeComment(none.deps, none.store, ANA, ID)).rejects.toMatchObject({ status: 404 });
    await expect(answerEpisodeComment(none.deps, none.store, ANA, 'x')).rejects.toMatchObject({ status: 400 });
    expect(other.store.pass).not.toHaveBeenCalled();
  });
  it('on the tick, one that fails does not hold the next', async () => {
    const { deps, store } = setup(comment());
    store.comment.mockRejectedValueOnce(new Error('down'));
    expect(await answerOverdueComments(deps, store)).toBe(1);
    expect(store.pass).toHaveBeenCalledTimes(1);
  });
});
