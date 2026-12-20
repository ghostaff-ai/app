# Our own harness: agents on any AI, in chat and in long jobs

**Priority:** high — Álvaro (2026-12-16): an organisation that has only OpenAI must be able to use Ghostaff
**Gate:** none
**Next:** build web search for our loop, then try an audio job; both are what keeps La Mesa and Productor on Claude Code

**Goal:** every agent, chatting or on a long job, runs on whichever AI account its organisation connected. The why is in [own-harness](../../decisions/own-harness.md).

## Where each thing runs

| | Chat | Long and scheduled jobs |
|---|---|---|
| Claude subscription | Claude Code, our prompt, its tools off | Claude Code |
| Claude key | our loop | our loop, only for the agents in the trial (step 4) |
| Google Cloud | our loop | none |
| OpenAI key | our loop | our loop, only for the agents in the trial whose `model` is one of OpenAI's |
| Other makers | later, an adapter each | the same adapter |

## Steps

- [x] 1. *(PR #298)* **Claude Code's private memory off in jobs** (`CLAUDE_CODE_DISABLE_AUTO_MEMORY`), so what an agent learns goes only to its memory in the record.
- [x] 2. **OpenAI in chat** (2026-12-16; tried on a local model with a tool, not yet on a real OpenAI key)**.** The loop (rounds, tools, stopping, usage) is one piece, and Anthropic and OpenAI adapters behind it. An OpenAI account counts as one agents run on. Through the Responses API with `store: false`.
- [x] 3. *(PR #303, and the engine's part after it)* **The long-job loop**, in the runner's container: the same loop plus what Claude Code gives a job today: running commands under the guard, reading, writing and editing files, searching, a cap on turns, summarising when the conversation grows too long, a transcript in the same shape `ghostaff leer` reads, and stopping and carrying on. No subagents at first. The maker's key never reaches the agent: root's proxy swaps it in, as `claudeProxy.ts` does for the subscription. *Built (`apps/runner/src/harness/`), in Claude Code's place with the same arguments and the same stream-json, and tried only against stand-ins for both makers. The engine sends a key (`RunSpec.ai`) only for the agents in the trial. It has no web search, no subagents and no commands in the background (one command may wait up to an hour).*
- [ ] 4. **The trial.** The agents in it are `HARNESS_TRIAL_AGENTS` (`scripts/env.sh`, per environment); Órdago's Comunidad is the first, as it can only read and has no timetable. A player's report starts it too, and goes to people as it came if that run fails, so the first real job is asked for by hand right after the deploy; if it goes wrong, Comunidad leaves the trial. *First job, 2026-12-16 (run 38966242): two invented reports, both judged by its rules, an order planted in one of them reported and not followed; 4 turns, $0.27, 2 min 33 s of which 2 min were the container starting. It stayed in the trial.* The other nine (Álvaro's yes, 2026-12-16, USD 50 at most, the cost read after each): asked for by hand of Producto, Finanzas, La Mesa, Productor and Legal too, which publish nothing and have no timetable before the 21st. They come out of the trial before then unless the results say otherwise. Not covered by them: changing code through a PR, web search and subagents, which our loop lacks. About ten real jobs of Ghostaff's own and Órdago's agents, on our loop, Claude Code and, as a yardstick, Hermes and Codex. Per job: was the result right, what it cost, how long it took, did it keep to its permissions, could we see all it did. Our loop runs jobs on keys once it does as well as Claude Code on at least eight of ten and breaks no permission.
  *Results, 2026-12-16: ten of ten jobs right, each checked against its sources; no permission broken; USD 17.28 for the last nine. [The table](#the-trials-ten-jobs).*
- [ ] 5. **Learning from finished work.** After a correction or a long job, one review turn proposes what to keep, into the agent's memory in the record. Only a clear lesson, never one taken from a mail or a web page. [The plan](learning-from-finished-work.md): lessons from answers and from corrections in the chat are on for Ghostaff and Órdago on beta.

## The trial's ten jobs

All on 2026-12-16, on the Claude key. Cost is the job plus the chat message that started it; minutes are the whole run.

| Agent | Job | Cost | Min | Turns | What the check found |
|---|---|---|---|---|---|
| Comunidad | two invented reports | 0.45 | 2.6 | 4 | right |
| Comunidad | three more, one ambiguous | 0.51 | 1.4 | 4 | right; longer than its own five-line rule |
| Finanzas | spending of two months by supplier | 0.36 | 2.6 | 7 | every figure, payer and line right |
| Producto | update goals from a note, commit | 1.11 | 1.6 | 15 | right; also wrote its memory, told to touch nothing else |
| Legal | a table against 18 pages, commit | 1.67 | 2.7 | 21 | right; also added notes and a chart proposal nobody asked for, with an invented time |
| La Mesa | fact-check an episode | 3.39 | 5.0 | 46 | found three real errors |
| Productor | fact-check a script | 2.57 | 5.6 | 25 | nine findings, every quote exact |
| Producto | answer a data question, commit | 3.25 | 9.3 | 47 | main query rerun: same figures |
| La Mesa | outline of the next episode | 3.57 | 4.8 | 50 | right but one line of a plan misread |
| Finanzas | what is missing to close the year | 0.85 | 2.9 | 18 | right, with one condition of an email left out |

Against the same agents on Claude Code, priced as if on the key: La Mesa 1.91 and 3.62, Productor 0.25 to 2.41, Producto's
Monday 4.29, Finanzas 0.32 and 0.44. The same range, but not the same jobs: none was run on both, and Hermes and Codex were not run.
Not tried: web search, audio, a change of code through a PR, subagents, and any maker but Anthropic.

To fix: «touch nothing else» loses to our own standing instruction to keep memory (`memoryGuide`, `runner.ts`); and
`pushed_work` was recorded false for one run that did push (3ef663ba).

ChatGPT plans stay on OpenAI's waitlist ([llm-connectors.md](llm-connectors.md)); the OpenAI adapter speaks the API they need.

## The Claude Team plan's API credit

USD 200 a month, lost if unused, for Ghostaff and Órdago (Álvaro, 2026-12-16). Chat spends it once its key is the first account in each organisation's list. **Long jobs wait for our own harness**: Álvaro turned down Claude Code on the key as a stopgap, so steps 3 and 4 come first. The trial in step 4 spends it too.

**Who stays on it** (Álvaro, 2026-12-17): Comunidad, Finanzas and Producto run on the key while it has credit, and on the Claude subscriptions once it is spent. La Mesa, Productor and Legal are back on the subscriptions until our loop searches the web and has made an audio.

**Spent by itself** (Álvaro, 2026-12-20): an owner tells the engine the key carries the credit, USD 200 renewing on the 20th at 00:14 Madrid (`settings_ai_credit`). With the accounts picked by «La que tenga más uso libre» it then goes before the subscriptions only while it is behind its month's pace, and the agents in this trial that fill spare credit (`fills_spare`) get extra runs on it while it is at least 10 points behind, so the month ends near zero instead of with credit lost. What it spent is counted from our own `ai_usage` since it last renewed: it misses the other users of the same credit (homelab's reviewer, the Desarrollo agent, local sessions), so it can look further behind than it is; Anthropic then refuses the key and the run moves on as below. Exact readings need an Admin key, which this individual Console account cannot make: Álvaro is asking Anthropic support whether setting it up as an organisation keeps the Team credit linked.

**When the credit is spent** Anthropic refuses the key and nothing is charged: the Console account has no card and no bought credit (read 2026-12-17). Chat and jobs then take the next account by themselves, and try the key again an hour later, which also picks up the renewal. A job cut halfway starts over on the subscription with its files as they were, told to look at what it had done (`runResume.ts`); its conversation is not carried over, as each harness keeps its own.

## Open

- `[unknown: how our prompts do on OpenAI's models; they have only been used with Claude. Needs an OpenAI key with a small spending limit in Conexiones on the beta]`
- On OpenAI an agent talks with `OPENAI_CHAT_MODEL` unless its own `model` is one of OpenAI's (`gpt-…`); then it runs only on the OpenAI accounts. Choosing one in the app is not built.
- **The key for trials**: none yet. Álvaro has no OpenAI API credit (2026-12-16), so our loop is tried first on the Claude credit; OpenAI's models need about USD 5 on an API account before a customer is offered them.
- A reply stopped halfway on OpenAI does not count the round that was cut: OpenAI says what it used only at the end.
- In the trial a run takes the first account in the owner's order, keys included, whose maker is the one of the agent's model (`pickAccount`, `runner.ts`); one refused moves it to the next, a key even halfway through the job (below). Extra runs on spare credit never use a key. Whether that order holds for every agent is settled at the end of step 4 with its cost in view.
