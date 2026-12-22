# One main agent, Dirección, with a chat hand and a deep hand

**Summary:** Every organisation has one main agent, Dirección: it answers in chat in seconds and launches itself on our runner when its chat tools are not enough.
**Binds:** apps/engine/src/delegation.ts, apps/engine/src/chat.ts, apps/engine/src/runner.ts

## Decisions (Jaime, 2026-11-28)

1. **One main agent for every organisation, named «Dirección»** (Jaime: «llámalo como lo quieras llamar»; the name is mine, it is the department's and Órdago already uses it). `MAIN_AGENT_NAME` changes; the name stays one constant.
2. **It has the power over everything**: the whole context, talking to the other agents, creating and removing agents, proposing. Every change to the team still waits for an owner's «Aprobar» (agent-settings.md decision 3), now including removing an agent, which leaves agent-settings.md's hard limits.
3. **One head, two hands (approach A, picked over «always runner» and «always chat»):** one agent, one chat, one memory. Every message is answered by a chat turn in seconds; when the answer needs something the chat turn has no tool for, it launches itself on our runner with a brief and says so, and the run reports in the same chat. Its timetable always runs on the runner.
   - *Rejected, always runner:* every «hola» takes minutes and costs a container; a non-technical customer's first impression is a wait.
   - *Rejected, always chat:* loses «clone the whole organisation», and would rebuild by hand what Claude Code already does.
4. **How it knows which hand to use: by the tools it has, not by how hard the question looks.** In chat it has the memory, the settings and every agent's recent runs. If answering needs anything else (a repo's code or files, BigQuery or another query, a whole transcript, changing the record), it calls `trabajar_a_fondo`. «Míralo a fondo» from a person always goes deep. It may answer what it knows first and say it checks.

## What this binds

- **It runs on our runner whatever its `runner` says**, reads every run of its organisation, and has every repo its team uses, read-only.
- **What it launches starts after its own message ends**: a chat has one reply being written at a time. One per reply; whoever asks must be able to talk to the agent brought in.
- **Its slug stays** when its name changes: its memory lives under it.

**Not built:** creating an agent on the runner from the chat, and following up on its own the answer of an agent it brought in with `encargar_a_agente`. Changing another agent's instructions is [agent-builder](../plans/ongoing/agent-builder.md), slice 4.

**Seen on the beta:** on 2026-12-10 Jaime asked in the chat for figures that live in BigQuery; it launched itself and answered in the same chat. Its Monday reviews of 7, 14 and 21 December ended well.
