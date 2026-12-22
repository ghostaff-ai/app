# What an agent reads on each turn

**Summary:** A turn carries a summary, the latest messages word for word and a search, never the whole conversation; each agent keeps its own memory in the record.
**Binds:** apps/engine/src/context.ts, apps/engine/src/memory.ts, supabase/migrations/20261126900000_conversation_summaries.sql, supabase/migrations/20261128600000_agent_memories.sql

**Context.** One chat per agent grows without end. Jaime, 2026-11-26: «Esto va a crecer hasta el infinito y no podemos estar mandando toda la conversación.» Built in #81 and #101.

## Decisions (Jaime, 2026-11-26)

1. **A turn never carries the whole conversation.** «Esto va a crecer hasta el infinito y no podemos estar mandando toda la conversación.» People get one chat per agent on purpose, so they never open a new conversation or think about context: managing it is ours, and it is part of the product. It replaces the morning's answer (the whole conversation, with the API's compaction at 150K tokens), which still let every turn grow to 150K tokens and did nothing on the subscription.
2. **A turn carries a summary, the latest messages word for word, and a search.** The agent's instructions; a summary of everything older, kept in Postgres; the messages after it, up to **about 30K tokens**; and a tool to search the conversation's older messages in Postgres (agentic search, no embeddings, as agreed in [agent-memory.md](../plans/ongoing/agent-memory.md)). This is the «running summary» of three-tabs.md decision 3; there is no other.
3. **The summary is rewritten in the background** once the latest messages pass the 30K tokens, after the reply is written, so nobody waits for it. It works the same on the three providers.
4. **The agent writes to its memory in the record at the end of each turn**, as runner agents do. It needs chat agents to reach the record ([agent-memory.md](../plans/ongoing/agent-memory.md)), and came after this one (#101).
5. **Without a record the agent still has its summary, latest messages and search**, only no memory. The record is made with the organisation ([record-store.md](../plans/ongoing/record-store.md), decision 4).

Jaime, 2026-11-26 (evening), on PR 2, once business-brain's PR 1 (ghostaff-ai/app#91) gave chat agents the record:

6. **The agent writes its memory itself, in its own turn**, as runner agents do: it has tools on its own store and its instructions tell it to keep what should still be true tomorrow before it answers. No second call after each reply. Rejected: a pass after every reply deciding what to keep, more reliable but one more call per message, which on the subscription spends its limit twice as fast.
7. **People see what each agent remembers now, read-only**: a «Memoria» row under the agent in Equipo, for whoever may see the agent, on business-brain's screens. Correcting and forgetting stay [agent-memory.md](../plans/ongoing/agent-memory.md)'s.

How decision 3 is built (the engine's choice, not Jaime's): the summary is written by the organisation's own AI account, through the same `Writer` and account order as a reply, with one prompt of ours. The API's on-demand compaction returns a signed block only the Messages API reads, and the subscription can't run it; Anthropic's docs list «your own summarizer» as a supported shape. One path, one prompt, three providers.

## Why the prefix stays the same

The prefix a turn sends is `tools` → `system` → summary → messages, byte-identical while the summary doesn't change, so it is cached: the clock is on each person's message, never in the system prompt. A Claude subscription sends one text prompt per reply.

**Seen on the beta (2026-12-22):** 165 of 229 chat replies and 497 of 504 runs read from the cache; a long chat of Finanzas has its summary; agents in two organisations keep notes in `memoria/agentes/<slug>/` during their turns.
