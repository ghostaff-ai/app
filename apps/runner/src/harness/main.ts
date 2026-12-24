// Ghostaff's own harness as a program, in Claude Code's place in the runner (main.ts, runClaude): the same
// arguments (claudeArgs in lib.ts), the prompt on stdin and stream-json on stdout, run as `agente`. The AI's key is
// not here: GHOSTAFF_AI_URL is root's proxy on 127.0.0.1 and GHOSTAFF_AI_TOKEN this run's placeholder (claudeProxy.ts).

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { anthropicMaker, anthropicSearch, isOpenAiModel, type Maker, type MakerOptions, openaiMaker, openaiSearch, type WebSearch } from '@ghostaff/harness';
import OpenAI from 'openai';
import { guardFor } from '../guard';
// Only log.warn and log.error here: they go to stderr, and stdout is the stream-json the runner reads.
import { log } from '../log';
import { webEvent, type WebFile } from '../web';
import { recordInstructions, runSkills, systemPrompt } from './instructions';
import { runJob } from './loop';
import { mcpTools } from './mcp';
import { loadSession, saveSession } from './session';
import { builtInTools, joinTools } from './tools';
import { webOf } from './web';

/** What a long job asks of any maker. */
const JOB_OPTIONS: MakerOptions = { effort: 'high', maxTokens: 32_000 };

/** The model that does the job, and its maker's search. */
function makerFor(model: string, url: string, token: string): { maker: Maker; search: WebSearch } {
  // The loop asks again by itself (RETRY_MS) and says so in the transcript.
  const common = { maxRetries: 0, timeout: 20 * 60_000 };
  if (isOpenAiModel(model)) {
    const client = new OpenAI({ ...common, apiKey: token, baseURL: `${url}/v1` });
    return { maker: openaiMaker(client, model, JOB_OPTIONS), search: openaiSearch(client) };
  }
  const client = new Anthropic({ ...common, apiKey: null, authToken: token, baseURL: url });
  return { maker: anthropicMaker(client, model, JOB_OPTIONS), search: anthropicSearch(client) };
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      print: { type: 'boolean', short: 'p' },
      verbose: { type: 'boolean' },
      model: { type: 'string' },
      'permission-mode': { type: 'string' },
      'output-format': { type: 'string' },
      allowedTools: { type: 'string' },
      'max-turns': { type: 'string' },
      'mcp-config': { type: 'string' },
      resume: { type: 'string' },
      web: { type: 'string' },
    },
  });
  const { GHOSTAFF_AI_URL: url, GHOSTAFF_AI_TOKEN: token, HOME: home, ...rest } = process.env;
  // OpenAI's library reads these by itself, and one may be a secret of the organisation's for its own commands.
  for (const name of Object.keys(process.env)) if (name.startsWith('OPENAI_')) delete process.env[name];
  const maxTurns = Number(values['max-turns']);
  if (!values.model || !url || !token || !home || !(maxTurns > 0)) throw new Error('set --model, --max-turns, GHOSTAFF_AI_URL, GHOSTAFF_AI_TOKEN and HOME');
  const cwd = process.cwd();
  const allowed = (values.allowedTools ?? '').split(',').filter(Boolean);
  const session = values.resume ? loadSession(home, values.resume, values.model) : null;
  const prompt = readFileSync(0, 'utf8');
  if (!prompt.trim()) throw new Error('no prompt');

  const stop = new AbortController();
  for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => stop.abort());

  const onSkillError = (e: unknown) => log.error('runner.harness.skill.read.failed', { error: e });
  const skills = runSkills(cwd, home, onSkillError);
  const emit = (event: Record<string, unknown>) => void process.stdout.write(`${JSON.stringify(event)}\n`);
  const { maker, search } = makerFor(values.model, url, token);
  const env = { ...rest, HOME: home };
  const web = values.web ? webOf({ file: JSON.parse(readFileSync(values.web, 'utf8')) as WebFile, search, tell: (d) => emit(webEvent(d)) }) : null;
  const own = builtInTools({ cwd, home, env, guard: guardFor(home), skills, web }, allowed);
  const mcp = values['mcp-config']
    ? await mcpTools(values['mcp-config'], allowed, cwd, (server, e) => log.error('runner.harness.mcp.start.failed', { server, error: e }))
    : null;
  try {
    const ok = await runJob({
      maker,
      system: systemPrompt({ cwd, home, today: new Date().toISOString().slice(0, 10), instructions: recordInstructions(cwd, home) }),
      prompt,
      tools: mcp ? joinTools(own, mcp) : own,
      maxTurns,
      session,
      sessionId: session?.id ?? randomUUID(),
      cwd,
      emit,
      save: (s) => saveSession(home, s),
      signal: stop.signal,
    });
    return ok ? 0 : 1;
  } finally {
    await mcp?.close();
  }
}

main().then(
  // Its last line may still be in the pipe: leave once it is written, whatever is left open.
  (code) => process.stdout.write('', () => process.exit(code)),
  (e: unknown) => {
    log.error('runner.harness.run.failed', { error: e });
    process.exit(2);
  },
);
