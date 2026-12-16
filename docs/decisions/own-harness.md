# Ghostaff runs on its own harness, with any AI behind it

**Summary:** Agents run on our own small loop, with any AI maker behind it; only a Claude subscription goes through Claude Code, and no other vendor's harness is embedded.
**Binds:** packages/harness/**, apps/engine/src/harness/**, apps/engine/src/chatStore.ts, apps/engine/src/claudeWriter.ts, apps/runner/src/main.ts

**Decision (Álvaro, 2026-12-16).** Which AI an organisation uses is something it plugs in, not our foundation. It replaces «Claude only in the engine for now» (2026-11-14, decision 4 of [llm-connectors.md](../plans/ongoing/llm-connectors.md)).

## Context

A harness is the loop between the model and the tools: it asks the model, checks and runs the tool it picked, gives back the result and goes round again. On 2026-12-16 chat on a key already ran on a loop of our own (`streamWith`), while every long or scheduled job needed Claude Code on a Claude subscription. An organisation with only an OpenAI key could save it and no agent used it.

## Decision

1. **One harness of our own for every key**, grown from the chat's loop rather than started from nothing: chat first, then long jobs on the runner. An AI maker is an adapter behind it.
2. **A Claude subscription stays on the unmodified Claude Code**, the only way Anthropic's terms leave for it.
3. **What an agent knows lives in Ghostaff, never in a harness**: memory, how-tos, permissions, approvals and transcripts. A harness's private memory is switched off.
4. **Every important feature also works on a pay-per-use key.** Anthropic and OpenAI decide who may use a subscription and can change it.
5. **The new long-job harness replaces nothing until it does as well on the same real jobs.**

## Rejected alternatives

- **Embedding Hermes** (Nous Research, MIT). It reaches many makers and we could read all of it, but it is about 1.3 million lines of a personal, single-tenant agent, in Python, moving daily. We would use its loop and carry the rest. It was the pick for a few hours on 2026-12-16, until Álvaro asked for our own.
- **Embedding Codex** (OpenAI, Apache 2.0). As large, and built around OpenAI's Responses API.
- **Each maker's own program.** One more connection to keep and test per maker, each deciding how our agents work.

Both stay useful as a yardstick and to read: how they summarise a long conversation, and Hermes's review that turns finished work into how-tos.

## What this binds

- `AGENTS.md` («We build our own harness») says it to every session; change both together.
- The loop stays small. What belongs to the product (a permission, an approval, a memory) goes in the engine's tools, not in the loop or in a maker's adapter.
- An adapter translates and nothing else. A feature only one maker has is optional, never required.
- Data leaves Europe with a key of Anthropic or OpenAI; the connect screen says so (invariant 2).

## Revisit when

- Anthropic lets a subscription be used outside Claude Code, or stops allowing it there.
- Keeping our long-job harness as good as Claude Code or Hermes on the same jobs costs more than adopting one.
