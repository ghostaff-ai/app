import { describe, expect, it } from 'vitest';
import { MESSAGE_COLUMNS, messageFromRow } from '../src/services';

// A reply waiting for an AI account to come back (paused_replies.sql) is still
// «working»; the app tells it from one at work by when it will try again
// (agent-working-look.md: a paused reply doesn't look alive).

const row = {
  id: 'm1',
  thread_id: 't1',
  author_kind: 'agent' as const,
  author_user: null,
  author_agent: 'a1',
  author_name: 'Dirección',
  parts: [],
  state: 'working' as const,
  steps: ['Las cuentas de IA están al límite. Te contesto mañana a las 9:00.'],
  created_at: '2026-12-12T10:00:00Z',
};

describe('messageFromRow', () => {
  it('says when a paused reply tries again', () => {
    expect(messageFromRow({ ...row, retry_at: '2026-12-13T08:00:00Z' }).retryAt).toBe('2026-12-13T08:00:00Z');
  });

  it('has no retry for a reply at work', () => {
    expect(messageFromRow(row).retryAt).toBeNull();
  });

  it('reads the column', () => {
    expect(MESSAGE_COLUMNS.split(', ')).toContain('retry_at');
  });
});
