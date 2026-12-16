// Ghostaff's own harness as a program, in Claude Code's place in the runner (main.ts, runClaude): the same
// arguments (claudeArgs in lib.ts), the prompt on stdin and stream-json on stdout, run as `agente`. The AI's key is
// not here: GHOSTAFF_AI_URL is root's proxy on 127.0.0.1 and GHOSTAFF_AI_TOKEN this run's placeholder (claudeProxy.ts).

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { anthropicMaker, isOpenAiModel, type Maker, type MakerOptions, openaiMaker } from '@ghostaff/harness';
import OpenAI from 'openai';
import { guardFor } from '../guard';
import { recordInstructions, skillsIn, systemPrompt } from './instructions';
import { runJob } from './loop';
import { mcpTools } from './mcp';
import { loadSession, saveSession } from './session';
import { builtInTools, joinTools } from './tools';

/** What a long job asks of any maker. */
const JOB_OPTIONS: MakerOptions = { effort: 'high', maxTokens: 32_000 };

function makerFor(model: string, url: string, token: string): Maker {
  // The loop asks again by itself (RETRY_MS) and says so in the transcript.
  const common = { maxRetries: 0, timeout: 20 * 60_000 };
  return isOpenAiModel(model)
    ? openaiMaker(new OpenAI({ ...common, apiKey: token, baseURL: `${url}/v1` }), model, JOB_OPTIONS)
    : anthropicMaker(new Anthropic({ ...common, apiKey: null, authToken: token, baseURL: url }), model, JOB_OPTIONS);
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

  const onSkillError = (e: unknown) => console.error('skill not read', e instanceof Error ? e.message : e);
  const skills = skillsIn(join(cwd, '.claude', 'skills'), onSkillError);
  const own = builtInTools({ cwd, home, env: { ...rest, HOME: home }, guard: guardFor(home), skills }, allowed);
  const mcp = values['mcp-config']
    ? await mcpTools(values['mcp-config'], allowed, cwd, (server, e) => console.error('mcp server left out', server, e instanceof Error ? e.message : e))
    : null;
  try {
    const ok = await runJob({
      maker: makerFor(values.model, url, token),
      system: systemPrompt({ cwd, home, today: new Date().toISOString().slice(0, 10), instructions: recordInstructions(cwd, home) }),
      prompt,
      tools: mcp ? joinTools(own, mcp) : own,
      maxTurns,
      session,
      sessionId: session?.id ?? randomUUID(),
      cwd,
      emit: (event) => void process.stdout.write(`${JSON.stringify(event)}\n`),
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
    console.error(e instanceof Error ? e.message : e);
    process.exit(2);
  },
);
