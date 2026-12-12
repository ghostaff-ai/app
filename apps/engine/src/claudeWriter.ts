// An agent answering in the chat on the organisation's Claude subscription: the
// unmodified Claude Code, `claude -p`, signed in with the token the owner got
// from Claude Code's own sign-in (claudeSession.ts), from the vault.
//
// Claude Code's own tools stay off. The connected accounts' tools (accounts.ts)
// reach it as an MCP server of the engine's, one per reply (toolServer.ts):
// on loopback, behind a token written only into the run's throwaway HOME,
// serving the reply's gated tools, so a write still waits for an owner.
//
// A turn's images (a photo sent in the chat, a guide's photo of the person's screen) and PDFs (a
// document sent in the chat) are written into a folder of their own inside the throwaway HOME, which
// becomes Claude Code's working folder: what it may read there is those files and nothing else (not
// mcp.json, which stays in HOME). The prompt names each file, and `Read` is allowed on those files only.
//
// What Claude Code reports on the way, its `rate_limit_event` lines and the
// `result` event's usage, goes to the reply's onUsage: the subscription's card
// shows its 5-hour and weekly limits from them.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Limits, limitsFromEvent, mergeLimits, NO_TOKENS, tokensFromUsage } from '@ghostaff/shared';
import { AiFailure, CHAT_EFFORT, type ModelTurn, type Writer } from './chat';
import { CLAUDE_SLOTS, makeHome, type PrintRunner, type Slots } from './claudeCode';
import { MCP_SERVER_NAME, startToolServer, type ToolServer } from './toolServer';

/** How long one answer may take before Claude Code is stopped. */
const RUN_TIMEOUT_MS = 5 * 60_000;

/**
 * The conversation as one prompt: Claude Code in print mode takes a single
 * message on stdin. `filePaths` are where the turns' files were written, in
 * the order writeFiles writes them (each turn's images, then its PDFs); each
 * turn with files names them.
 */
export function transcript(messages: ModelTurn[], filePaths: string[] = []): string {
  let next = 0;
  const turns = messages.map((m) => {
    const photos = (m.images ?? []).map(() => filePaths[next++]).filter((p): p is string => !!p);
    const pdfs = (m.documents ?? []).map((d) => ({ name: d.name, path: filePaths[next++] })).filter((d): d is { name: string; path: string } => !!d.path);
    const lines = [photos.length ? photoLine(photos) : '', pdfs.length ? pdfLine(pdfs) : ''].filter(Boolean);
    return lines.length ? { ...m, content: [m.content, ...lines].join('\n\n') } : m;
  });
  const [only] = turns;
  if (turns.length === 1 && only?.role === 'user') return only.content;
  const lines = turns.map((m) => (m.role === 'assistant' ? `Tú: ${m.content}` : m.content));
  return [
    'La conversación hasta ahora, en orden; cada mensaje empieza con quién lo escribe («Tú» eres tú):',
    '',
    '<conversacion>',
    lines.join('\n\n'),
    '</conversacion>',
    '',
    'Contesta ahora al último mensaje. Escribe solo tu respuesta, sin poner tu nombre delante.',
  ].join('\n');
}

function photoLine(paths: string[]): string {
  const files = paths.map((p) => `«${p}»`).join(', ');
  const what = paths.length === 1 ? 'va una foto' : `van ${paths.length} fotos`;
  return `Con este mensaje ${what}. Ábrela${paths.length === 1 ? '' : 's'} con tu herramienta Read antes de contestar: ${files}.`;
}

function pdfLine(pdfs: Array<{ name: string; path: string }>): string {
  const files = pdfs.map((d) => `«${d.path}» (${d.name})`).join(', ');
  const what = pdfs.length === 1 ? 'va un PDF' : `van ${pdfs.length} PDF`;
  return `Con este mensaje ${what}. Léelo${pdfs.length === 1 ? '' : 's'} con tu herramienta Read antes de contestar: ${files}.`;
}

/**
 * Claude Code's arguments; with `mcpConfigPath`, the reply's tools server and
 * leave to use it; with `readable`, its `Read` tool on those files and no other.
 */
export function claudeArgs(model: string, system: string, mcpConfigPath?: string, readable: string[] = []): string[] {
  // Absolute paths in a permission rule start with «//».
  const allowed = [...(mcpConfigPath ? [`mcp__${MCP_SERVER_NAME}`] : []), ...readable.map((p) => `Read(/${p})`)];
  return [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--model',
    model,
    '--system-prompt',
    system,
    // No built-in tools (Read only for a photo or a PDF), no MCP server but ours, nothing kept on disk.
    '--tools',
    readable.length ? 'Read' : '',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--effort',
    CHAT_EFFORT,
    ...(mcpConfigPath ? ['--mcp-config', mcpConfigPath] : []),
    ...(allowed.length ? ['--allowedTools', allowed.join(',')] : []),
  ];
}

/** How long a reply waits for a free Claude Code slot when it has nothing to fall back on. */
const SLOT_WAIT_MS = 60_000;

export interface SubscriptionOptions {
  timeoutMs?: number;
  slots?: Slots;
  /** All slots busy: fail at once (so the key answers) instead of waiting. */
  busyFails?: boolean;
}

/**
 * A Writer that runs Claude Code on the organisation's subscription. Stopped (`signal`), Claude Code
 * is killed at once, so the subscription spends nothing more on it.
 */
export function subscriptionWriter(token: string, run: PrintRunner, model: string, opts: SubscriptionOptions = {}): Writer {
  const slots = opts.slots ?? CLAUDE_SLOTS;
  return async ({ system, messages, tools, onText, onTool, onUsage, signal }) => {
    const release = opts.busyFails ? slots.tryTake() : await slots.take(SLOT_WAIT_MS, signal);
    if (!release) throw new AiFailure('busy', 'every claude code slot is busy');
    try {
      signal?.throwIfAborted();
      await runOnce(token, run, model, opts.timeoutMs, { system, messages, tools, onText, onTool, onUsage, signal });
    } finally {
      release();
    }
  };
}

async function runOnce(
  token: string,
  run: PrintRunner,
  model: string,
  timeoutMs: number | undefined,
  { system, messages, tools, onText, onTool, onUsage, signal }: Pick<Parameters<Writer>[0], 'system' | 'messages' | 'tools' | 'onText' | 'onTool' | 'onUsage' | 'signal'>,
): Promise<void> {
  const home = await makeHome();
  let server: ToolServer | null = null;
  try {
    let configPath: string | undefined;
    if (tools.specs.length) {
      server = await startToolServer(tools, onTool);
      configPath = await writeMcpConfig(home.path, server);
    }
    const files = await writeFiles(home.path, messages);
    const child = run(claudeArgs(model, system, configPath, files.paths), {
      home: home.path,
      token,
      stdin: transcript(messages, files.paths),
      ...(files.dir ? { cwd: files.dir } : {}),
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void child.kill();
    }, timeoutMs ?? RUN_TIMEOUT_MS);
    const stop = () => void child.kill();
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    let result: { is_error?: boolean; subtype?: string; api_error_status?: number; usage?: unknown } | null = null;
    let limits: Limits | null = null;
    try {
      for await (const line of child.lines) {
        let event: {
          type?: string;
          event?: { type?: string; delta?: { type?: string; text?: string } };
          is_error?: boolean;
          subtype?: string;
          api_error_status?: number;
          usage?: unknown;
        };
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' && event.event.delta?.type === 'text_delta') {
          const text = event.event.delta.text ?? '';
          if (text) onText(text);
        } else if (event.type === 'rate_limit_event') {
          limits = mergeLimits(limits, limitsFromEvent(event));
        } else if (event.type === 'result') {
          result = event;
        }
      }
      const code = await child.done;
      if (signal?.aborted) {
        // Killed: no result to read the tokens from, but the limits it reported still go to the account's card.
        if (limits) onUsage?.({ model, effort: CHAT_EFFORT, tokens: NO_TOKENS, limits });
        signal.throwIfAborted();
      }
      if (timedOut) throw new AiFailure('failed', 'claude code took too long', limits);
      // Never the result's text in the error: only its status.
      if (!result) throw new AiFailure('failed', `claude code ended without an answer (exit ${code})`, limits);
      if (result.is_error) {
        const status = result.api_error_status;
        const atLimit = status === 429 || [limits?.fiveHour, limits?.sevenDay].some((w) => w?.status === 'rejected');
        const kind = atLimit ? 'limited' : status === 401 || status === 403 ? 'refused' : 'failed';
        throw new AiFailure(kind, `claude code failed (${status ?? result.subtype ?? 'error'})`, limits);
      }
      onUsage?.({ model, effort: CHAT_EFFORT, tokens: result.usage ? tokensFromUsage(result.usage) : NO_TOKENS, limits });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      await child.kill();
    }
  } finally {
    // Waits for a tool call still running, so nothing touches the reply after it has ended.
    await server?.close();
    await home.remove().catch(() => {});
  }
}

/**
 * Each turn's images and PDFs as files, turn by turn (its images, then its PDFs), in a folder of
 * the run's HOME that holds nothing else (Claude Code's working folder); removed with HOME. The
 * names are ours, never the person's: transcript names each PDF as it was sent.
 */
async function writeFiles(home: string, messages: ModelTurn[]): Promise<{ dir: string | null; paths: string[] }> {
  const files = messages.flatMap((m) => [
    ...(m.images ?? []).map((i) => ({ kind: 'photo', ext: 'jpg', data: i.data })),
    ...(m.documents ?? []).map((d) => ({ kind: 'document', ext: 'pdf', data: d.data })),
  ]);
  if (files.length === 0) return { dir: null, paths: [] };
  const dir = join(home, 'files');
  await mkdir(dir, { mode: 0o700 });
  const paths: string[] = [];
  const counts = new Map<string, number>();
  for (const f of files) {
    const n = (counts.get(f.kind) ?? 0) + 1;
    counts.set(f.kind, n);
    const path = join(dir, `${f.kind}-${n}.${f.ext}`);
    await writeFile(path, Buffer.from(f.data, 'base64'), { mode: 0o600 });
    paths.push(path);
  }
  return { dir, paths };
}

/** Where Claude Code finds the reply's tools server: a file only the run's HOME holds, never an argument. */
async function writeMcpConfig(home: string, server: ToolServer): Promise<string> {
  const path = join(home, 'mcp.json');
  const config = { mcpServers: { [MCP_SERVER_NAME]: { type: 'http', url: server.url, headers: { Authorization: `Bearer ${server.token}` } } } };
  await writeFile(path, JSON.stringify(config), { mode: 0o600 });
  return path;
}
