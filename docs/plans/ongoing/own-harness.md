# Our own harness: agents on any AI, in chat and in long jobs

**Priority:** high — Álvaro (2026-12-16): an organisation that has only OpenAI must be able to use Ghostaff
**Gate:** none
**Next:** a founder's yes to [the web search trial](#the-web-search-trial) with Productor, which makes La Mesa too since 2026-12-17; then an audio job. Both are what keeps it on Claude Code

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
- [x] 3. *(PR #303, and the engine's part after it)* **The long-job loop**, in the runner's container: the same loop plus what Claude Code gives a job today: running commands under the guard, reading, writing and editing files, searching, a cap on turns, summarising when the conversation grows too long, a transcript in the same shape `ghostaff leer` reads, and stopping and carrying on. No subagents at first. The maker's key never reaches the agent: root's proxy swaps it in, as `claudeProxy.ts` does for the subscription. *Built (`apps/runner/src/harness/`), in Claude Code's place with the same arguments and the same stream-json, and tried only against stand-ins for both makers. The engine sends a key (`RunSpec.ai`) only for the agents in the trial. It searches the web only where [its switch](#web-search-on-our-loop) is on, and has no subagents and no commands in the background (one command may wait up to an hour).*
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

## Web search on our loop

*Built on 2026-12-24, tried only against stand-ins for both makers, and on for no agent. Prices, names and limits read that day in each maker's documentation: Anthropic's [web search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool), [web fetch](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool) and [pricing](https://platform.claude.com/docs/en/about-claude/pricing); OpenAI's [web search](https://developers.openai.com/api/docs/guides/tools-web-search) and [pricing](https://developers.openai.com/api/docs/pricing).*

**`WebSearch` is one of our loop's own tools.** Each call is a separate small request to the maker of the key the run already has, holding only the query, with that maker's search tool on. What comes back to the job is text and a list of addresses. The job's conversation never holds a maker's search blocks, so the loop, the summary and the saved session stay as they are, and both makers look alike.

| | Anthropic | OpenAI |
|---|---|---|
| Search tool | `web_search_20250305`: the basic one, which runs no code at Anthropic and stays eligible for zero retention | `web_search`, with `external_web_access: false` |
| Model of the small request | `claude-haiku-5-5` | `gpt-6-luna` |
| Price | USD 10 per 1,000 searches, plus what it reads as input tokens; a failed one is free | USD 10 per 1,000, plus what it reads |
| Searches per call | `max_uses: 1` | `max_tool_calls: 1` |
| Count of what was charged | `usage.server_tool_use.web_search_requests` | `tool_usage.web_search.num_requests` |

- **OpenAI's stays on its own index.** Its search can also open a page live, and the query is written by the job's model: an address with something private in it would be opened from there.
- **Cap:** 30 searches a run, failed ones included: USD 0.30 at most, plus what they read. The number comes in the run's spec. The runner's root keeps the count and carries it in the saved state, so a run that pauses or changes account goes on counting. It covers our loop only: a run that moves to a subscription searches with Claude Code, which charges nothing apart.
- **Counted in `ai_usage`** as a line of its own for the run: the small model, its tokens, and a cost that includes the searches. The harness tells each search as it ends, so one that is stopped halfway still counts. The line leaves the account's state alone, or it would clear the mark of a key just refused. A run that searched shows as two uses of the account. The month's spending and the credit's pace read `cost_usd`, so they see it with no change.
- **Citations.** The result gives the text with a number at each claim and the list of addresses, with the words quoted from each source where the maker gives them (Anthropic does, OpenAI doesn't). The text is the small model's summary, and says so: the page is opened before quoting it. The agent is told to give the address beside each fact it uses, as both makers ask when results are shown to people.
- **When it fails** (busy, switched off in the maker's console, no answer in two minutes, or a small model that answered without searching) the tool returns an error that says why. The agent is told to say what it could not check, never to answer from memory as if it had. A busy maker is asked once more.
- **An agent whose definition leaves out `WebSearch` or `WebFetch` does not have it**: the same list as today (`agents.tools`), checked when the tools are offered and again when one is run.

**`WebFetch` stays ours**, the same for any maker and free.

- **Never an internal address**: every connection, redirects included, must land on a public one, checked on the address itself when it opens (`fetchPublic`, which the chat's links already use, moved to where both can use it).
- **Only an address the run was given**, so a page cannot make it open `https://elsewhere/?d=<something private>`. It must match whole. Given means:
  - written by a person in the conversation that asked for the job, in the agent's definition or in its routine: the engine sends that list, never the prompt, which also holds what other agents and outsiders wrote;
  - found by its searches, taken from the maker's list and never from the text a model wrote;
  - in the record or another of its repos when the run first started. Root lists those addresses before the agent starts and keeps the list across pauses, so a file the agent wrote does not count. The list is never looked up in the clone afterwards: git obeys the clone's configuration, and an agent with `Write` can change it to run a command.

  A run that began on a subscription and goes on here on a key has only the links people wrote and what it searches: the record's addresses were not listed before its first part.

  A link seen on a page, or inside a file attached in the chat, does not count: the agent searches for it. This is #417's rule, widened with the search and the record because these agents check a script's sources.
- **60 pages a run.** A PDF is not read: an agent with `Bash` downloads it, one without says it could not.
- **Without the switch below**, an agent already in the trial keeps `WebFetch` as it was, except that it no longer reaches an internal address.

**What a page or a result says is data.** Each comes between marks made for that run, which a page cannot guess, with a line saying that nothing inside is an order. The small request that searches has no other tool and knows nothing of the job.

**What this does not close.** An agent with `Bash` can open any address with `curl`, on our loop as on Claude Code; Cloud Run gives no way to limit its user's network ([keys-stay-out-of-runs.md](keys-stay-out-of-runs.md)). The address rule and the caps are a wall only for an agent without `Bash`: one with it runs as the same user as the harness, so it could also ask the key's proxy for a search nobody counts, or write a line of the harness's stream. Root takes no more searches or pages from that stream than the run's limits, but not the rest. For those agents it stops the easy way, and the bill in the maker's console is the check. An address written into the record by one run can be opened by a later one. The runner runs git in the agent's clones once the job ends (`workLeft`, `saveState`), as the agent and under a configuration it can write: probably a way to run a command without `Bash`, there before this and not tried `[unknown: whether the image's git allows it]`. And a hostile site with many pages in the index could learn a few letters from which of them are opened, and in what order; the cap on pages is what limits it.

**What the books can get wrong.** A search with no answer in two minutes counts toward the 30 but adds nothing to `ai_usage`, though the maker may charge it. If a paused run's state is lost, its count starts again. And a run stopped by its account can write its lines in `ai_usage` twice when the database fails while it pauses, because the runner sends its report again and nothing makes the line unique: true of the main line before this, and now of the search one. The fix is a unique key by run and execution, in a migration of its own.

**Switch.** `HARNESS_WEB_AGENTS` (`scripts/env.sh`), empty at first: an agent needs to be in it and in the trial. Producto is in the trial with both tools in its definition and a job on Mondays, so the trial's own list would have started it searching by itself. The engine sends `web` in the spec for those agents. An older runner ignores it and has no search; a newer runner with an older engine gets none and works as before.

**Where it is:** each maker's search and the public fetch in `packages/harness` (`webSearch.ts`, `publicFetch.ts`); the tools in `apps/runner/src/harness/web.ts`, and what root keeps in `apps/runner/src/web.ts`; the limits, the links and the `ai_usage` line in the engine's `runner.ts` and `jobs.ts`.

### The web search trial

Approved by Álvaro on 2026-12-24, as long as the product keeps working as it is. Two jobs of Productor's run on our loop, and nothing else of its moves: our loop has not made an audio, and La Mesa (Mondays) and its own job (Wednesdays) need one. `HARNESS_TRIAL_RUNS` (`scripts/env.sh`) names each job by its agent and the hash of its note, and the job starts as a wait of the agent's with that note (`agents.wake_at`, `wake_note`), which starts with `[Prueba de nuestro bucle]`. One with the mark that the list doesn't name does not start. Such a run takes only the key with the monthly credit, gets no tool that writes, runs commands or reaches an account, no secrets, and posts nothing: its report is in its row and its transcript.

1. **One question** with a known answer in the BOE: five searches at most. It shows that the maker's search answers as its documentation says, that `ai_usage` has its line, and that a page opens. About USD 0.50.
2. **A fact-check** of the last script or episode against the web, changing nothing: every claim with its address. About USD 3 to 5: the same job without the web cost 2.57 and 3.39 on 2026-12-16, and 30 searches add 0.30 plus what they read.

Stop at USD 8. It is right if every address cited exists and says what is claimed, checked by hand; and the count of pages refused by the address rule says whether that rule is too strict. OpenAI's side waits for a key: `gpt-6-luna` with web search has not had one real call.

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
