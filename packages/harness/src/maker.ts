// Ghostaff's own harness (docs/decisions/own-harness.md): what its two loops share, the chat's
// (apps/engine/src/harness/loop.ts) and the long jobs', still to build (docs/plans/ongoing/own-harness.md). An AI maker is a
// Maker behind them: an adapter translates to that maker's API and nothing else.

import type { Limits, TokenUsage } from '@ghostaff/shared';

/** An API effort level (docs/plans/ongoing/model-routing.md). */
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface Picture {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  data: string;
}

export interface ModelTurn {
  role: 'user' | 'assistant';
  content: string;
  /** Pictures that go with this turn, before its text (a guide's photo of the person's screen). */
  images?: Picture[];
  /** PDFs that go with this turn, after its pictures and before its text (a document sent in the chat), with their names. */
  documents?: { mediaType: 'application/pdf'; data: string; name: string }[];
}

/** A tool as a model is told of it; `input_schema` is JSON Schema. */
export interface ToolSpec {
  name: string;
  description: string;
  input_schema: object;
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /** The model wrote an input that cannot be read: the tool does not run and the model is told. */
  unreadable?: true;
}

export interface ToolResult {
  id: string;
  content: string;
  isError: boolean;
  /** Pictures the tool gives back, after its text. */
  images?: Picture[];
}

/** What the model said in one round, once it has finished. Its text went out through `onText` as it came. */
export interface Answer {
  calls: ToolCall[];
  /** The maker's safety stop: the model would not answer. */
  refused: boolean;
  /** It ran out of room halfway: what it was going to ask for, if anything, is not in `calls`. */
  cut: boolean;
  tokens: TokenUsage;
}

/** One conversation with a model, kept in the maker's own shape. */
export interface Conversation {
  /**
   * One request. `onSpent` hears what it has used so far, as the maker tells it, so a reply stopped halfway
   * still counts. Throws what the maker's library throws, or an AiFailure.
   */
  ask(on: { onText: (t: string) => void; onSpent: (t: TokenUsage) => void; signal?: AbortSignal }): Promise<Answer>;
  /** The results of every call of the last answer, for the next `ask`. */
  giveResults(results: ToolResult[]): void;
  /** Something else said to the model, for the next `ask`. */
  say(text: string): void;
  /** The whole conversation as JSON the same maker's `start` takes back, to carry on in another process. */
  saved(): unknown[];
}

/** An AI maker's model. */
export interface Maker {
  model: string;
  effort: Effort;
  /** `saved` carries on an earlier conversation of this maker's, before `messages`. */
  start(req: { system: string; messages: ModelTurn[]; tools: ToolSpec[]; saved?: unknown[] }): Conversation;
}

export interface MakerOptions {
  effort: Effort;
  /** The most one answer may write. */
  maxTokens: number;
}

/** Why an AI account could not answer. `busy` is ours (no free Claude Code slot), not the account's. */
export type FailureKind = 'busy' | 'limited' | 'refused' | 'failed';

/** A failure an AI account's writer explains, with the limits Claude Code reported if any. */
export class AiFailure extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
    readonly limits: Limits | null = null,
  ) {
    super(message);
  }
}

/** What kind of failure an error is: ours, or an HTTP status from the provider's SDK. */
export function failureKind(e: unknown): FailureKind {
  if (e instanceof AiFailure) return e.kind;
  const status = (e as { status?: unknown } | null)?.status;
  if (status === 429 || status === 529) return 'limited';
  if (status === 401 || status === 403) return 'refused';
  return 'failed';
}
