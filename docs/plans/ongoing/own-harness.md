# Our own harness: agents on any AI, in chat and in long jobs

**Priority:** high — Álvaro (2026-12-16): an organisation that has only OpenAI must be able to use Ghostaff
**Gate:** none
**Next:** step 3: the long-job loop in the runner, tried against Claude Code on the same jobs

**Goal:** every agent, chatting or on a long job, runs on whichever AI account its organisation connected. The why is in [own-harness](../../decisions/own-harness.md).

## Where each thing runs

| | Chat | Long and scheduled jobs |
|---|---|---|
| Claude subscription | Claude Code, our prompt, its tools off | Claude Code |
| Claude key or Google Cloud | our loop | today none; our loop from step 4 |
| OpenAI key | our loop | our loop from step 4 |
| Other makers | later, an adapter each | the same adapter |

## Steps

- [ ] 1. *(PR #298)* **Claude Code's private memory off in jobs** (`CLAUDE_CODE_DISABLE_AUTO_MEMORY`), so what an agent learns goes only to its memory in the record.
- [x] 2. **OpenAI in chat** (2026-12-16; tried on a local model with a tool, not yet on a real OpenAI key)**.** The loop (rounds, tools, stopping, usage) is one piece, and Anthropic and OpenAI adapters behind it. An OpenAI account counts as one agents run on. Through the Responses API with `store: false`.
- [ ] 3. **The long-job loop**, in the runner's container: the same loop plus what Claude Code gives a job today: running commands under the guard, reading, writing and editing files, searching, a cap on turns, summarising when the conversation grows too long, a transcript in the same shape `ghostaff leer` reads, and stopping and carrying on. No subagents at first. The maker's key never reaches the agent: root's proxy swaps it in, as `claudeProxy.ts` does for the subscription.
- [ ] 4. **The trial.** About ten real jobs of Ghostaff's own and Órdago's agents, on our loop, Claude Code and, as a yardstick, Hermes and Codex. Per job: was the result right, what it cost, how long it took, did it keep to its permissions, could we see all it did. Our loop runs jobs on keys once it does as well as Claude Code on at least eight of ten and breaks no permission.
- [ ] 5. **Learning from finished work.** After a correction or a long job, one review turn proposes what to keep, into the agent's memory in the record. Only a clear lesson, never one taken from a mail or a web page.

ChatGPT plans stay on OpenAI's waitlist ([llm-connectors.md](llm-connectors.md)); the OpenAI adapter speaks the API they need.

## The Claude Team plan's API credit

USD 200 a month, lost if unused, for Ghostaff and Órdago (Álvaro, 2026-12-16). Chat spends it once its key is the first account in each organisation's list. **Long jobs wait for our own harness**: Álvaro turned down Claude Code on the key as a stopgap, so steps 3 and 4 come first. The trial in step 4 spends it too.

## Open

- `[unknown: how our prompts do on OpenAI's models; they have only been used with Claude. Needs an OpenAI key with a small spending limit in Conexiones on the beta]`
- On OpenAI an agent talks with `OPENAI_CHAT_MODEL` unless its own `model` is one of OpenAI's (`gpt-…`); then it runs only on the OpenAI accounts. Choosing one in the app is not built.
- **The key for trials** lives in organisation Ghostaff, deactivated (Álvaro, 2026-12-16). Only a test agent given a `gpt-…` model uses it.
- A reply stopped halfway on OpenAI does not count the round that was cut: OpenAI says what it used only at the end.
- A run takes only a Claude subscription today (`runner.ts`); which account a job takes when there are several, with keys among them, is settled in step 4 with its cost in view.
