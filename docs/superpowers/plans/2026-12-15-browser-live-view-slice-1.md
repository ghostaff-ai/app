# A person takes the agent's browser (slice 1: the pipe, one tab) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agent with `agents.browser` calls `necesito_persona`, the run waits, the person behind it gets a push and a card, drives that tab from their phone, and taps «Listo» or «No puedo»; nobody coming ends it on its own.

**Architecture:** The runner (root) launches Chromium as `agente` with a debugging port on 127.0.0.1; Playwright's MCP server attaches to it through a stdio gate that asks root before every browser call. `necesito_persona` is a local tool of the runner's `ghostaff` MCP server: it asks the engine to open a `browser_handoffs` row (the database decides who, when, and posts the card and the push), then streams the tab over a private Supabase Realtime broadcast channel `handoff:<id>` and plays the phone's input back over CDP, polling the engine every 5 s until the row is closed. The database is the one truth for status and deadlines; the tick closes what the runner stopped reporting.

**Tech Stack:** TypeScript (pnpm monorepo), vitest 4 (runner, engine, shared), jest + Testing Library (app), Postgres migrations + pgTAP, Supabase Realtime (`@supabase/realtime-js` 2.119.0, the workspace's version), Chrome DevTools Protocol over Node 22's global `WebSocket`, `@playwright/mcp` 0.0.87 (`--cdp-endpoint`), Expo Router (JS only: ships over the air).

**Spec:** `docs/plans/ready/browser-live-view.md` (Design 1–6, Slices 1, «Answered by Jaime»). Builds on `docs/plans/ready/browser-on-the-runner.md` slice 1 (`apps/runner/src/browser.ts`). Slices 2 and 3 are not here (end of this file).

## Global Constraints

- Only an agent with `browser` gets `necesito_persona`; only the run's person may join; a hand-off is joinable only while `waiting`/`live`.
- Inputs: `motivo` 1–200 characters, `que_hacer` at most 500. Outcomes, exactly: `hecho`, `cancelado` (optional reason), `caducado`, each with the page's URL and title.
- Deadlines (spec, builder's call): 10 min to open; 15 min of control from joining, extended while an input arrived in the last 2 min; at most 6 hand-offs per run; one open at a time per run.
- Hard cap on control (plan's call): 30 min from joining, so the longest hand-off is 40 min; the runner sets `MCP_TOOL_TIMEOUT=2700000` (45 min) for runs with `browser`.
- Who is asked: whoever launched the run (`agent_runs.requested_by`), else whoever answered the decisions that woke it, else `agents.reports_to`; never the owners as a fallback; nobody → `cancelado` at once.
- Quiet hours: 22:00–08:00 in the person's latest phone time zone (`device_tokens.time_zone`, `Europe/Madrid` without one, as `push_hold_until`): `cancelado` «fuera de horario», no card, no push.
- Frames: JPEG quality 60, at most 5 a second, only on change (the screencast sends on repaint). Nothing of a frame or a keystroke is logged, stored, put in the transcript or the agent's context; the engine logs events and counts only (`apps/engine/src/log.ts`).
- Chromium never runs as root (Dockerfile:41-45: the container is the boundary only for `agente`). Fresh profile directory per run, deleted at its end.
- The push carries names and ids only (architecture.md, «Only names travel»).
- Every new table has `org_id`, RLS on and a pgTAP test (AGENTS.md rule 2); the app writes only through `security definer` functions, each classified in `packages/shared/src/services/settings.ts` (rule 6).
- Code and comments in English; every word a person or the agent reads in Spanish.
- New migration version greater than `20261214500000` (`bash scripts/check-migration-order.sh`).
- `pnpm check` green at every commit; a PR, landed with `pnpm pr:land` (the diff reaches `apps/runner`, `apps/engine`, `supabase/`).

## Review Focus

1. **The phone's network drops mid-hand-off** (lift, tunnel): on rejoin the phone sends `hello` again and the runner answers with a full frame at once; the hand-off stays `live` and its deadline is unchanged. → Task 7 test `a second hello re-sends the last frame`, Task 12 test `rejoining says hello again`.
2. **The agent fires browser calls in parallel with `necesito_persona`**: a call already running finishes before the person gets the tab; one arriving during the hand-off is answered «La persona tiene el navegador» without reaching Playwright. → Task 6 tests.
3. **The run ends, crashes or hits its timeout with a hand-off open**: the row is closed `expired` (by the runner's `finally`, else by the tick within a minute of the run stopping its polls), the card says «Caducado», the phone's screen says it is over. → Task 3 test `the tick closes a hand-off whose run stopped polling`, Task 9 test `closing the desk closes an open hand-off`.
4. **Someone else opens the link** (another member, another organisation, a forwarded push): no row, no channel, the screen says it is not theirs. → Task 2 pgTAP `another member cannot join or hear`, Task 12 test `a hand-off that is not yours`.
5. **A slow phone** (bad 4G) falls behind the frames: at most 2 frames unacknowledged, older ones dropped, never queued. → Task 7 test `never more than two frames unseen`.

---

### Task 1: Gate: Supabase Realtime fits, or the Redis fallback

Not code: a check whose outcome decides the relay. **Tasks 2–13 start only once this says «Realtime».**

**The question:** On the beta and prod Supabase projects (`rggvcvnstbitbdptiwtk`, `krhhndjjqmmkzjmwwazv`), do Realtime's limits (broadcast payload size, messages per second per project, concurrent connections and channels) fit a live hand-off of 5 JPEG frames a second of the measured size, with headroom for 20 at once; can the engine mint a token Realtime accepts on a private channel for a runner that is not a signed-in person (a JWT with role `browser_relay` and a `handoff` claim, signed with the project's legacy JWT secret or an imported signing key); and do the frames stay in the EU (which Realtime node a phone in Spain and the runner in `europe-west1` reach)?

- [ ] **Step 1: Measure a frame.** From a scratch folder, headless Chromium at 390×844, device scale 2, `Page.startScreencast({ format: 'jpeg', quality: 60, maxWidth: 780, maxHeight: 1688 })` on three login pages (Ashby, Mercor, `the-internet.herokuapp.com/login`): record the largest frame's base64 size.
- [ ] **Step 2: Read the limits** for each project's plan (Supabase dashboard › Organization › Billing, and Realtime's settings) and the signing keys (`curl -s https://<ref>.supabase.co/auth/v1/.well-known/jwks.json`: an empty `keys` list means the legacy HS256 secret signs; a key there means asymmetric signing, and minting needs an imported key).
- [ ] **Step 3: Probe beta.** A throwaway private channel with a temporary policy for role `browser_relay` (migration applied by hand to beta, reverted after): a JWT minted with the secret from Step 2 joins it; a 2× Step 1 payload goes runner → subscriber; 10 messages a second for 60 s arrive. Note which region the socket reached (Realtime's `phx_reply` and response headers).
- [ ] **Step 4: Write the outcome** in the spec's «Risks» line «Realtime limits», with numbers and date, and commit `docs: comprobación de los límites de Realtime para la vista en directo` straight to `develop` (Markdown only).
- **Decision:** all three yes → «Realtime», go on. Payload or rate short → «Redis»: stop, and replace the relay token (Task 3) and the link (Task 8) with engine-held WebSockets over Memorystore Redis pub/sub in `europe-west1` (same events, same `RelayLink` interface), in a plan of their own. Token refused for a custom role only → use role `authenticated` with `sub` set to the hand-off's id and the `handoff` claim, and adjust Task 2's policies. Frames routed outside the EU for a person in the EU → stop and ask Jaime.

### Task 2: The database: `browser_handoffs` and its rules

**Files:**
- Create: `supabase/migrations/20261215100000_browser_handoffs.sql`
- Create: `supabase/tests/database/browser_handoffs.test.sql`

**Interfaces:**
- Produces: table `public.browser_handoffs` (`id uuid pk`, `org_id`, `agent_id`, `run_id → agent_runs on delete cascade`, `person_id → auth.users on delete cascade`, `message_id → messages on delete set null`, `motivo text` 1–200, `que_hacer text` ≤500, `status text check (status in ('waiting','live','done','cancelled','expired'))`, `reason text` ≤200, `open_by`, `joined_at`, `control_until`, `hard_end`, `last_input_at`, `runner_seen_at`, `ended_at`, `created_at`); unique partial index on `(run_id) where status in ('waiting','live')`.
- Produces: `agent_runs.answered_by uuid references auth.users on delete set null` (who answered the decisions that woke an `answer` run).
- Produces (service role only): `open_browser_handoff(target_run uuid, why text, done_means text) returns jsonb` → `{"id": uuid, "openBy": timestamptz, "tokenUntil": timestamptz}` (`tokenUntil` = now + 41 min: 10 to open, 30 of control, 1 of margin) or `{"refused": 'no_browser'|'nobody'|'quiet_hours'|'no_time'|'too_many'|'one_open'}`; `poll_browser_handoff(target uuid, target_run uuid, active boolean) returns table (status text, reason text)`; `close_browser_handoff(target uuid, target_run uuid) returns void`; `expire_browser_handoffs() returns integer`.
- Produces (a signed-in person): `join_browser_handoff(target uuid) returns public.browser_handoffs`; `end_browser_handoff(target uuid, done boolean, why text default null) returns public.browser_handoffs`.
- Produces (helpers): `handoff_topic(topic text) returns uuid` (as `typing_thread`, `20261128950000_chat_presence.sql`), `handoff_is_open(target uuid) returns boolean` (security definer, for policies), `in_quiet_hours(person uuid, at timestamptz default now()) returns boolean`, `set_browser_handoff_status(target uuid, to_status text, why text) returns void` (internal: the row and its card's part in one place).
- Produces: role `browser_relay` (nologin, granted to `authenticator`, usage on schema `realtime`, select/insert on `realtime.messages` only); policies on `realtime.messages` for `authenticated` (the hand-off's person, while open) and `browser_relay` (`handoff_topic(realtime.topic()) = (auth.jwt() ->> 'handoff')::uuid` and open).
- Produces: message part `{ type: 'navegador', handoffId, motivo, personId, personName, status, openBy, controlUntil }` (Task 10's `BrowserPart`).

- [ ] **Step 1: Write the pgTAP test** `browser_handoffs.test.sql`, in the style of `run_outbox.test.sql` (a run on an agent with `browser`, its person a member): `open` posts one agent message in `agent_chat(agent)` whose parts are a text part with the motivo and one `navegador` part with status `waiting`, `ping` `informa`, and inserts one `push_outbox` row for the person only (`title` the agent's name, `body` `Te necesita`, `data.route` `/navegador/<id>`), none for a follower; `the person behind`: requested_by, else answered_by, else reports_to, and a run with none answers `{"refused":"nobody"}`; `not the owners`: an owner who is none of the three gets nothing; `quiet hours`: a device in `America/New_York` at 03:00 there answers `quiet_hours` and writes no row; `no_time` when `deadline_at` is under 41 min away; `too_many` on the 7th; `one_open` while one is waiting; `no_browser` for an agent without it; `join` by the person sets `live`, `joined_at`, `control_until = joined_at + 15 min`, `hard_end = joined_at + 30 min`, and the part's status; `another member cannot join or hear`: `join` raises 42501 and, as that member, the select policy on `realtime.messages` for `handoff:<id>` returns nothing; `end` with `done` true → `done`, false with a reason → `cancelled` and the reason; a second `end` raises; `poll` with `active` moves `control_until` to `now() + 2 min`, never past `hard_end`; `poll` past `open_by` while waiting, or past `control_until` while live, answers `expired`; `expire_browser_handoffs` closes a live row whose `runner_seen_at` is 2 min old, and one whose run is no longer `running`; each close updates the part's status; another organisation's member reads no row (`select` policy: `person_id = auth.uid()` only).
- [ ] **Step 2: Run** `pnpm db:start && pnpm db:reset && pnpm db:test` — FAIL (no table).
- [ ] **Step 3: Write the migration.** `open_browser_handoff` checks the run is `running` and its agent has `browser`, resolves the person as `coalesce(requested_by, answered_by, case when requested_by is null and answered_by is null then reports_to end)`, requires them to be a member with `thread_level_for(agent_chat(agent), person) <> 'none'`, then the refusals in the order of the test; inserts the row (`open_by = now() + 10 min`), the message (as `post_to_agent_chat`, `20261128700000_group_chat_per_agent.sql`, with the two parts and `ping` `informa`, so `messages_notify` pushes no follower) and, when `wants_push(person, org, agent, 'reply')` and a device exists, one `push_outbox` row (`kind` `reply`, `collapse_id` the chat's id; never held: quiet hours already refused). Card text part (plan's call): the motivo, then «Si no ves el botón para abrirlo, actualiza la app de Ghostaff.». Revoke/grant as `fire_outside_aviso` (`20261214400000_outside_avisos.sql:116-117`).
- [ ] **Step 4: Run** `pnpm db:test` and `bash scripts/check-migration-order.sh` — PASS.
- [ ] **Step 5: Commit** `feat(db): browser_handoffs, quién y cuándo se pide una persona`.

### Task 3: The engine: open, poll and close a hand-off for a run

**Files:**
- Create: `apps/engine/src/handoffs.ts`
- Modify: `apps/engine/src/runTools.ts:105-113` (export `workingRun`)
- Modify: `apps/engine/src/app.ts` (beside `/runs/:id/tools`, :385-406; `AppDeps` :75-135 gains `handoffs?: HandoffDeps`)
- Modify: `apps/engine/src/server.ts` (deps beside `outsideAvisos` :582; tick step beside `expired` :494)
- Test: `apps/engine/test/handoffs.test.ts`, `apps/engine/test/handoffs.db.test.ts`

**Interfaces:**
- Consumes: Task 2's functions; `workingRun(chat, deps, caller, runId, nonce): Promise<{ run: RunRecord; agent: ChatAgent }>`.
- Produces: `POST /runs/:id/handoffs` `{ nonce, motivo, que_hacer? }` → `{ outcome: 'cancelado', reason: string }` or `{ handoff: string, openBy: string, relay: { url: string; apikey: string; token: string; topic: string } }`; `POST /runs/:id/handoffs/:handoff` `{ nonce, active: boolean }` → `{ status: 'waiting'|'live'|'done'|'cancelled'|'expired', reason: string | null }`; `POST /runs/:id/handoffs/:handoff/close` `{ nonce }` → `{ ok: true }`. All as our runner (ID token + nonce, `Cache-Control: no-store`).
- Produces: `relayToken(secret: string, handoffId: string, expiresAt: Date): string` (HS256 JWT: `role` `browser_relay`, `handoff`, `exp` = `tokenUntil`, `iat`; Node `crypto.createHmac`, no new dependency); `REFUSALS: Record<string, string>`; `supabaseHandoffStore(admin, afterPost?)` with `open`, `poll`, `close`, `expire`.

- [ ] **Step 1: Write the failing tests.** `handoffs.test.ts` with a fake store: `refused words` maps each code to its Spanish reason (`quiet_hours` → «fuera de horario», `nobody` → «no hay nadie a quien pedírselo», `no_time` → «no queda tiempo en esta ejecución», `too_many` → «ya has pedido ayuda 6 veces en esta ejecución», `one_open` → «ya hay una petición abierta», `no_browser` → «esta ejecución no tiene navegador»); a motivo of 0 or 201 characters, or a `que_hacer` of 501, is 400; another run's nonce is 403 before the store is called; `relayToken` decodes to the claims above and verifies with the secret; without `SUPABASE_JWT_SECRET` every open answers `cancelado` «la vista en directo no está configurada» and logs `engine.handoff.off`; nothing logged holds the motivo. `handoffs.db.test.ts` (as `outsideAvisos.db.test.ts`): open → the message and push row exist and `afterPost` ran once; poll as the run → `live` after the person joins (`asPersonFactory`); `the tick closes a hand-off whose run stopped polling`.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/engine exec vitest run test/handoffs.test.ts` and `pnpm test:db` — FAIL.
- [ ] **Step 3: Implement** `handoffs.ts` (three handlers over `workingRun`, store over the RPCs, `relayToken`), the routes, and wiring: `SUPABASE_ANON_KEY` (env) and `SUPABASE_JWT_SECRET` (secret) read in `server.ts`; tick step `handoffs: { run: () => store.expire(), fallback: 0 }`. Log `engine.handoff.opened|refused|ended` with run, agent, outcome or reason code only.
- [ ] **Step 4: Run** both — PASS; `pnpm check`.
- [ ] **Step 5: Commit** `feat(engine): el motor abre, consulta y cierra la petición de una persona`.

### Task 4: The engine: who answered, the prompt, the deploy

**Files:**
- Modify: `apps/engine/src/decisionWakes.ts:202-234` (`AnsweredInRecord.answeredBy`, selected in `due`)
- Modify: `apps/engine/src/runner.ts:522-548` (`launch` takes `answeredBy`), `:864` (`startAnswered` passes the latest answer's answerer), `:981-1185` (`composePrompt`: `HANDOFF_LINE` when `agent.browser`)
- Modify: `apps/engine/src/jobs.ts:106`, `apps/engine/src/jobsStore.ts` (`startRun` writes `answered_by`)
- Modify: `scripts/env.sh` (`SUPABASE_ANON_KEY` per environment: public, AGENTS.md rule 3), `scripts/deploy-engine.sh:19-20` (pass it; mount `SUPABASE_JWT_SECRET` when the secret exists, as the optional secrets at :43-60)
- Test: `apps/engine/test/runner.test.ts` (`describe('composePrompt')` :1251, `startAnswered` tests), `apps/engine/test/decisionWakes.db.test.ts`

**Interfaces:**
- Produces: `HANDOFF_LINE: string` exported from `runner.ts`, naming `mcp__ghostaff__necesito_persona` (plan's words): «Si una página te pide iniciar sesión, un código que no puedes leer o un CAPTCHA, llama a `mcp__ghostaff__necesito_persona` con un `motivo` de una línea para la persona («Inicia sesión en Mercor para enviar tu candidatura»). Espera a que termine. Nunca escribas una contraseña. Si vuelve `caducado` o `cancelado`, sigue tus instrucciones para lo que tiene que terminar una persona. Tras `hecho`, la sesión sirve para el resto de esta ejecución: no vuelvas a pedirla para el mismo portal.»

- [ ] **Step 1: Write the failing tests:** a prompt for an agent with `browser` contains `HANDOFF_LINE`, one without does not; `startAnswered` with two decisions answered by Ana then Bea starts a run whose row has `answered_by` = Bea; `due` returns `answeredBy`.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/engine exec vitest run test/runner.test.ts` — FAIL.
- [ ] **Step 3: Implement**; `requested_by` stays null on `answer` runs (it drives the fail streak, `20261213950000_agent_ping_levels.sql:318,350`).
- [ ] **Step 4: Run** the tests, `pnpm test:db`, `bash -n scripts/deploy-engine.sh` — PASS.
- [ ] **Step 5: Commit** `feat(engine): quién contestó despierta la ejecución; el prompt nombra necesito_persona`.

### Task 5: The runner launches Chromium; Playwright attaches

**Files:**
- Create: `apps/runner/src/chromium.ts`
- Modify: `apps/runner/src/browser.ts` (`browserServer`, `mcpServersConfig`)
- Test: `apps/runner/test/chromium.test.ts`, `apps/runner/test/browser.test.ts`

**Interfaces:**
- Produces: `chromiumArgs(profileDir: string): string[]`; `launchChromium(ids: { uid: number; gid: number }, onExit: (code: number | null) => void): Promise<{ cdpUrl: string; profileDir: string; close(): Promise<void> }>` (spawned as `agente`, profile in a fresh `mkdtemp` it owns, port read from `<profile>/DevToolsActivePort`, profile removed on `close`); `browserServer(outputDir: string, cdpUrl: string, gateUrl: string): StdioServer & { env: Record<string, string> }`; `mcpServersConfig(account, browser: { outputDir: string; cdpUrl: string; gateUrl: string } | null)`.

- [ ] **Step 1: Write the failing tests:** `chromiumArgs` holds `--headless=new`, `--no-sandbox`, `--remote-debugging-address=127.0.0.1`, `--remote-debugging-port=0`, `--user-data-dir=<dir>`, `--no-first-run`, and no `--remote-debugging-pipe`; `browserServer` is `command: 'ghostaff-gate'` with args `['playwright-mcp', '--cdp-endpoint', <cdpUrl>, '--output-dir', <dir>, '--idle-timeout', '0']`, `env: { GHOSTAFF_GATE: <gateUrl> }`, and none of `--isolated`, `--executable-path`, `--headless`; the existing config test keeps both servers. A `chromium.live.test.ts`, skipped unless `CHROMIUM_PATH` is set (as `forgejo.live.test.ts`), launches and reads `/json/version` from `cdpUrl`.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/runner exec vitest run test/browser.test.ts test/chromium.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Port, not pipe (plan's call): Playwright's `--cdp-endpoint` takes a URL and Chromium's port serves both clients at once. `--idle-timeout 0` (plan's call): the runner owns the browser's life.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(runner): el runner lanza Chromium como agente y Playwright se conecta a él`.

### Task 6: The browser gate

**Files:**
- Create: `apps/runner/src/browserGate.mjs` (plain node, like `gh.mjs`), `apps/runner/src/handoffDesk.ts`
- Modify: `apps/runner/Dockerfile` (wrapper `/usr/local/bin/ghostaff-gate`, as `gh` at :80-86)
- Test: `apps/runner/test/browserGate.test.ts`, `apps/runner/test/handoffDesk.test.ts`

**Interfaces:**
- Produces (gate, run by Claude Code as `agente`): a line pass-through of MCP JSON-RPC between Claude Code and `playwright-mcp`; before forwarding a `tools/call` it `POST`s `<GHOSTAFF_GATE>/begin` → `200 { ticket }` or `409`, and after the child's answer to that id `POST /end { ticket }`; `409`, or root unreachable, answers the call itself: `{ content: [{ type: 'text', text: 'La persona tiene el navegador. Espera a que termine.' }], isError: true }` (fails closed). Export `gateDecision(line: string): { call: boolean; id: unknown }` for tests.
- Produces (root): `createDesk(): HandoffDesk` with `serveGate(): Promise<{ url: string; close(): void }>` (127.0.0.1, `isLoopbackHost` as `pastRuns.ts`), `hold(maxWaitMs: number): Promise<void>` (held from now; resolves when calls in flight reach 0, or after `maxWaitMs` = 30 000, plan's call), `release(): void`, `held(): boolean`.

- [ ] **Step 1: Write the failing tests:** with a fake child echoing calls, a call while not held reaches the child and its answer reaches Claude Code unchanged; `a call during the hand-off never reaches Playwright` (held → the refusal text, child saw nothing); `root unreachable refuses`; `initialize` and `tools/list` pass even while held; `hold waits for a call in flight`; an `/end` with an unknown ticket changes nothing.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/runner exec vitest run test/browserGate.test.ts test/handoffDesk.test.ts` — FAIL.
- [ ] **Step 3: Implement.** The gate's state lives in root, the only place that knows a hand-off is open (plan's call); the gate script holds no state.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(runner): la puerta del navegador: nada de Playwright mientras lo tiene la persona`.

### Task 7: CDP and the streamer

**Files:**
- Create: `apps/runner/src/cdp.ts`, `apps/runner/src/streamer.ts`
- Test: `apps/runner/test/streamer.test.ts` (a `FakeCdp` recording calls and emitting events), `apps/runner/test/streamer.live.test.ts` (skipped without `CHROMIUM_PATH`)

**Interfaces:**
- Consumes: Task 8's `RelayLink` (`send(event, payload)`, `on(event, cb)`, `close()`), the protocol in Task 8.
- Produces: `connectCdp(httpUrl: string): Promise<Cdp>` (`Cdp.send(method, params?, sessionId?)`, `Cdp.on(event, cb)`, `close()`); `startStreamer(cdp: Cdp, link: RelayLink, opts?: { now?: () => number }): Promise<Streamer>` with `page(): Promise<{ url: string; title: string }>`, `lastInputAt(): number | null`, `stop(): Promise<void>`.

- [ ] **Step 1: Write the failing tests** (FakeCdp): the streamed tab is the newest open `page` target (plan's call for one tab); `hello {width: 390, height: 844, dpr: 3}` → `Emulation.setDeviceMetricsOverride({ width: 390, height: 844, deviceScaleFactor: 3, mobile: true })`, `Emulation.setTouchEmulationEnabled({ enabled: true, maxTouchPoints: 5 })`, `Page.startScreencast({ format: 'jpeg', quality: 60, maxWidth: 780, maxHeight: 1688 })` (twice the CSS size at most, plan's call); every `Page.screencastFrame` is acked, at most one `frame` sent per 200 ms (the newest); `never more than two frames unseen` until a `seen` arrives; `a second hello re-sends the last frame`; `input tap {x, y}` → `Input.dispatchTouchEvent` `touchStart` then `touchEnd` at those points; `press` → `touchStart`, then `touchEnd` 600 ms later; `wheel {dx, dy}` → `Input.dispatchMouseEvent({ type: 'mouseWheel', … })` (plan's call over synthesized gestures: immediate); `text` → `Input.insertText`; `key Enter|Backspace|Tab` → `keyDown`/`keyUp` with codes 13/8/9; any other key, a text over 1 000 characters or a point outside the viewport is dropped; after a tap the streamer evaluates the focused element and sends `focus { editable, password }`; `stop` → `Page.stopScreencast`, `Emulation.clearDeviceMetricsOverride`, touch emulation off. Live test: a data-URL page with an input, a tap and `text` make its value what was sent.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/runner exec vitest run test/streamer.test.ts` — FAIL.
- [ ] **Step 3: Implement** over Node 22's global `WebSocket` (no new dependency), flat sessions (`Target.attachToTarget({ flatten: true })`).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(runner): el runner emite la pestaña y reproduce los toques del móvil`.

### Task 8: The relay link and its protocol

**Files:**
- Create: `apps/runner/src/relay.ts`, `packages/shared/src/handoffs.ts` (protocol half; Task 10 adds the part)
- Modify: `apps/runner/package.json` (`@supabase/realtime-js` `2.119.0`, pinned), `pnpm-lock.yaml`
- Test: `apps/runner/test/relay.test.ts`

**Interfaces:**
- Produces (protocol, one event name per message on channel `handoff:<id>`): phone → runner `hello { width, height, dpr }`, `input { kind: 'tap'|'press', x, y } | { kind: 'wheel', x, y, dx, dy } | { kind: 'text', text } | { kind: 'key', key: 'Enter'|'Backspace'|'Tab' }`, `seen { seq }`, `end {}`; runner → phone `frame { seq, jpeg, width, height }` (`jpeg` base64), `focus { editable, password }`. Constants `HANDOFF_EVENTS`, `MAX_TEXT_INPUT = 1000`, `MAX_UNSEEN = 2`, `handoffTopic(id: string): string`.
- Produces: `RelayLink` interface; `joinRelay(relay: { url: string; apikey: string; token: string; topic: string }, onTrouble: (kind: string) => void): Promise<RelayLink>` (private channel, `broadcast: { self: false }`, rejoins on its own).

- [ ] **Step 1: Write the failing tests:** `the runner's copy matches the app's`: the runner's protocol constants equal `packages/shared/src/handoffs.ts`'s (imported by relative path; AGENTS.md «One source per fact»); `joinRelay` joins `topic` private, with `token` as its access token, and an unknown event or a payload over 2 MB is dropped before any handler (fake `RealtimeClient`).
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/runner exec vitest run test/relay.test.ts` — FAIL.
- [ ] **Step 3: Implement.** `RelayLink` is the seam the Redis fallback would replace (Task 1).
- [ ] **Step 4: Run** — PASS; `pnpm check`.
- [ ] **Step 5: Commit** `feat(runner): el enlace con el móvil por un canal privado de Realtime`.

### Task 9: `necesito_persona`, end to end in the runner

**Files:**
- Create: `apps/runner/src/handoff.ts`
- Modify: `apps/runner/src/accountTools.ts:89-153` (local tools; the server starts for a browser run without account tools; a long call answers as SSE with a `: keepalive` comment every 30 s, plan's call)
- Modify: `apps/runner/src/lib.ts:273-302` (`agentEnv` gains `MCP_TOOL_TIMEOUT: '2700000'` for browser runs)
- Modify: `apps/runner/src/main.ts:422-451` (launch Chromium, desk, gate, tool, config), `:655-665` (`finally`: close desk, Chromium, profile)
- Test: `apps/runner/test/handoff.test.ts`, `apps/runner/test/accountTools.test.ts`, `apps/runner/test/lib.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 5–8.
- Produces: `LocalTool { spec: ListedTool; run(input: unknown): Promise<{ content: string; isError: boolean }> }`; `serveAccountTools(o: { ask: AskEngine; onError; saveFile; fromEngine: boolean; local: LocalTool[] })`; `necesitoPersona(deps: { ask: AskEngine; desk: HandoffDesk; cdp: Cdp; join: typeof joinRelay; stream: typeof startStreamer; pollMs?: number }): LocalTool & { close(): Promise<void> }`. The tool answers (JSON text): `{ "resultado": "hecho"|"cancelado"|"caducado", "motivo"?: string, "url": string, "titulo": string }`.

- [ ] **Step 1: Write the failing tests** (fake engine, desk, streamer): a motivo of 201 characters is refused without asking the engine; an engine refusal answers `cancelado` with its reason at once and never holds the desk; open → desk held → poll every 5 s with `active` true only when an input came since the last poll → `done` answers `hecho` with the page's URL and title, releases the desk and stops the streamer; `cancelled` with a reason → `cancelado` and that `motivo`; `expired` → `caducado`; an `end` event on the link polls at once; a second call while one is open → `cancelado` «ya hay una petición abierta» without asking the engine; `closing the desk closes an open hand-off` (`/close` called, streamer stopped); the server lists `necesito_persona` with no engine tools; a call held 61 s gets keepalive comments (fake timers); `agentEnv` for a browser run holds `MCP_TOOL_TIMEOUT` and no hand-off value is ever printed (`redact` list gets the relay token).
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/runner exec vitest run test/handoff.test.ts test/accountTools.test.ts test/lib.test.ts` — FAIL.
- [ ] **Step 3: Implement**; the tool's description (Spanish) is `HANDOFF_LINE`'s first sentence plus the inputs.
- [ ] **Step 4: Run** — PASS; `pnpm check`; `docker build -f apps/runner/Dockerfile .` builds.
- [ ] **Step 5: Commit** `feat(runner): necesito_persona: la ejecución espera a que la persona termine`.

### Task 10: Shared: the part and the services

**Files:**
- Modify: `packages/shared/src/handoffs.ts` (part), `packages/shared/src/index.ts` (export)
- Create: `packages/shared/src/services/handoffs.ts`, `packages/shared/src/services/realtime.ts` (moves `keepSubscribed` and `RealtimeTrouble` out of `services/index.ts:2213-2266`)
- Modify: `packages/shared/src/services/settings.ts:1761-1935` (classify the new functions)
- Test: `packages/shared/test/handoffs.test.ts`

**Interfaces:**
- Produces: `BrowserPart` (the shape in Task 2), `isBrowserPart(p: MessagePart): p is BrowserPart & MessagePart`; `readHandoff(client, id): Promise<Handoff | null>`; `joinHandoff(client, id): Promise<Handoff>`; `endHandoff(client, id, o: { done: boolean; reason?: string }): Promise<Handoff>`; `openHandoffRelay(client, id, on: { frame(f); focus(f); trouble(kind) }): { hello(v); input(i); seen(seq); end(); leave() }` (sends `hello` on every SUBSCRIBED). `Handoff = { id, agentId, motivo, status, openBy, controlUntil, reason }`.
- Classification: `join_browser_handoff`, `end_browser_handoff` → `{ reach: 'never', why: "a person's own login in the agent's browser" }`; the rest `not_a_setting`.

- [ ] **Step 1: Write the failing tests:** `isBrowserPart` accepts the part and refuses one without `handoffId`; `endHandoff` calls `end_browser_handoff` with `{ target, done, why }`; `openHandoffRelay` joins `handoff:<id>` private and says `hello` again after a rejoin; `apps/engine/test/settings.test.ts` stays green.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/shared exec vitest run test/handoffs.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS; `pnpm check`.
- [ ] **Step 5: Commit** `feat(shared): la tarjeta del navegador y sus servicios`.

### Task 11: The card in the agent's chat

**Files:**
- Create: `apps/mobile/components/chat/BrowserCard.tsx`
- Modify: `apps/mobile/components/chat/Message.tsx:565-695` (render it; a message with a `navegador` part shows the card, not its text part)
- Test: `apps/mobile/__tests__/BrowserCard.test.tsx`

**Interfaces:**
- Consumes: `BrowserPart`, `isBrowserPart`.

- [ ] **Step 1: Write the failing tests** (words are the plan's call): for its person, `waiting` shows the motivo, «Te queda N min» from `openBy` and the button «Abrir navegador» that pushes `/navegador/<id>`; `live` shows «Abierto en tu móvil» and the button; `done` «Hecho», `cancelled` «No se pudo», `expired` «Caducado», none with a button; another member sees «Se lo ha pedido a <personName>» and no button; the countdown never goes below 0.
- [ ] **Step 2: Run** `pnpm app:test -- BrowserCard` — FAIL.
- [ ] **Step 3: Implement** with the card styles of `KeyAskCard.tsx` (one accent button, 44 px).
- [ ] **Step 4: Run** `pnpm app:typecheck && pnpm app:test` — PASS.
- [ ] **Step 5: Commit** `feat(app): la tarjeta «Abrir navegador» en el chat del agente`.

### Task 12: The live-view screen

**Files:**
- Create: `apps/mobile/app/(app)/navegador/[handoff].tsx`, `apps/mobile/lib/hooks/useHandoff.ts`, `apps/mobile/lib/navegador/gestures.ts`
- Test: `apps/mobile/__tests__/navegador.test.tsx`, `apps/mobile/__tests__/handoffGestures.test.ts`

**Interfaces:**
- Consumes: Task 10's services and protocol.
- Produces: `gestureOf(samples: { x: number; y: number; t: number }[]): { kind: 'tap' | 'press' | 'wheel'; x: number; y: number; dx?: number; dy?: number }` (tap: moved under 8 px and held under 500 ms; press: held 500 ms or more; otherwise wheel deltas, plan's call); `useHandoff(id)`.

- [ ] **Step 1: Write the failing tests:** `gestureOf` for a tap, a long press and a drag of −300 px (`wheel`, `dy` 300); the screen joins (`joinHandoff`) on mount, then shows frames full screen under one bar with the motivo, the time left, «Listo» (main) and «No puedo» (quieter: asks an optional reason in one line, then ends with `done: false`); «Listo» calls `endHandoff({ done: true })`, sends `end` and leaves; `focus { editable: true }` focuses a hidden `TextInput` (`secureTextEntry` when `password`) whose changes go as `text` and whose Enter/Backspace/Tab go as `key`; a keyboard button in the bar raises it whatever the focus says (a field inside a CAPTCHA's iframe, plan's call); each shown frame sends `seen`; `rejoining says hello again`; `a hand-off that is not yours` (no row) shows «Este navegador no es para ti» and no frame; `done`/`expired` (from polling `readHandoff` every 5 s) shows «Ya ha terminado» and a button back to the chat. Nothing typed is kept in state beyond the input's own value, cleared after each send.
- [ ] **Step 2: Run** `pnpm app:test -- navegador handoffGestures` — FAIL.
- [ ] **Step 3: Implement** with `PanResponder` and a data-URI `Image` sized to the CSS viewport sent in `hello` (no native module: ships over the air).
- [ ] **Step 4: Run** `pnpm app:typecheck && pnpm app:test` — PASS.
- [ ] **Step 5: Commit** `feat(app): la vista en directo del navegador del agente`.

### Task 13: Docs, land, and the first hand-off on beta

**Files:**
- Modify: `docs/architecture.md` (How an agent works, step 4: the browser, the gate, `necesito_persona`; «How a push reaches a phone»: the hand-off's own push; «Known gaps»: while a hand-off is open, an agent that deliberately drives Chromium's debugging port from Bash bypasses the gate, since both run as `agente` on 127.0.0.1)
- Modify: `docs/plans/ready/browser-live-view.md` (`**Next:**` slice 2; the calls this plan made, under «Decided by the builder»)

- [ ] **Step 1:** Update both docs; read the whole diff against AGENTS.md's «Before you push» list.
- [ ] **Step 2:** `pnpm pr:land` until it exits 0; on beta, store `SUPABASE_JWT_SECRET` in Secret Manager and redeploy the engine.
- [ ] **Step 3: Acceptance on beta** with a test agent of organisation Ghostaff with `browser`: it opens `https://the-internet.herokuapp.com/login`, waits 6 min (the blocked call outlives a 5-minute HTTP timeout), calls `necesito_persona`; on the phone, type a canary (`canario-<random>`) in the password field and tap «Listo» without submitting; the agent snapshots the page; then a second hand-off where the person logs in (`tomsmith`), and the agent reports the page's «You logged into a secure area!». Pass: both outcomes `hecho`; the card went «Abierto en tu móvil» → «Hecho»; the run's transcript (`ghostaff leer`) does not contain the canary; a third hand-off left unopened ends `caducado` within 11 min. (Quiet hours and who is asked are proven by Task 2's pgTAP, not here.)
- [ ] **Step 4:** Note the outcome, the prompt-cache cost of the turn after a long hand-off (spec, «Left to the builder») and the frame sizes seen, in the spec; commit to `develop` (Markdown only).

## Next plans

- Slice 2, real portals: selects and pickers, new tabs and pop-ups with a tab switcher, «Pegar enlace», tuned mobile viewport, the web app's screen (and the old builds' «Ábrelo en la web» line), takeover by a second device; tried by Jaime on Ashby and one login portal.
- Slice 3, Empleo uses it: its `agentes/empleo/AGENTS.md` (by Jaime), `portales.md`, and the funnel's hand-off column.
