# A person takes the agent's browser from their phone: login and CAPTCHA hand-off

**Priority:** high. Jaime (2026-12-15): Empleo stopped at a login and told him to apply himself. «Esto lo tenemos que arreglar», and it has to scale: from his phone, for any agent and any organisation.
**Gate:** [browser-on-the-runner.md](browser-on-the-runner.md) slice 1 live on beta (it is: Empleo has run on it since 2026-12-14).
**Next:** slice 1 is built on `feat/browser-live-view` and waits to land and be tried on beta (open items below), then slice 2. Álvaro to see it (product decided by both since 2026-11-21).

## Why (Jaime, 2026-12-15)

- Empleo, on the runner's headless browser, stops at every portal that needs a login (Mercor, Braintrust, Arc, YC Work at a Startup, Workday) and at Ashby's image CAPTCHA (8 of its 14 Ashby sends so far). Each one goes to «Para terminar tú», which Jaime finishes later on his Mac with Claude Code. On 2026-12-15 that list held 15 applications, none sent.
- He wants the agent to **ask him at the moment it hits the wall**, on his phone. He opens the agent's browser there, logs in or solves the CAPTCHA himself, and the agent **carries on alone**.
- It must be a platform capability («Ghostaff uses Ghostaff»): any agent with a browser, any organisation, not something for Empleo alone.
- Chosen with Jaime (2026-12-15): first, **the agent waits with the browser open, and nothing of the session is kept** (in line with browser-on-the-runner.md's non-goal «storing passwords or session cookies on the server»). Keeping a session per portal is a later step, only if he finds himself logging in too often.

## Goals

1. An agent with `agents.browser` can **ask for a person** in the middle of a run, saying why («Inicia sesión en Mercor»). The run waits, spending no tokens, until the person is done, gives up, or a deadline passes.
2. The person it answers to gets a **push** and a **card in the agent's chat**. One tap opens a **live view** of that browser tab on their phone (or the web app), sized to the phone, which they drive with taps, typing and scrolling.
3. When they tap «Listo», the agent gets the browser back, logged in or past the CAPTCHA, and goes on in the same run.
4. If nobody comes in time, the agent is told so and follows its own instructions. For Empleo, the application goes to «Para terminar tú», as today.
5. It works for every organisation at once. Live views are rare (a person is needed), so this scales with people, not with runs.

## Non-goals

- Keeping a person's session, cookies or password between runs (Later: saved sessions).
- Solving CAPTCHAs, or anything that gets around bot detection. The **person** solves the CAPTCHA, in the real page; no solving service, no stealth plugins, no faked fingerprints.
- Watching the agent work live (a read-only view of every run). Possible on the same pipe later, not now.
- LinkedIn Easy Apply or any automation inside LinkedIn: unchanged, always him, from a link.
- A rented browser (Browserbase, Steel…): Later, only if this one proves too hard.

## Anti-goals (a failure even if it works)

- Anyone but the intended person seeing or driving the browser: another member, another organisation, or someone holding a forwarded link.
- What the person types (a password, a code) ending up anywhere: a log, a transcript, the agent's context, a screenshot in the chat.
- Frames of the person's session stored anywhere, or leaving the EU.
- The agent acting on the page while the person drives it.
- A run that hangs: a hand-off nobody answers must end on its own.

## Approaches (chosen: 1)

- **1. Our own stream of the tab (CDP screencast).** The runner already holds the browser. It streams JPEG frames of the page with Chrome's own `Page.startScreencast` and plays the person's input back with `Input.dispatch*`, through a relay, because the runner, a Cloud Run job, takes no inbound connection. Everything stays in Ghostaff and in the EU (invariant 2), with no new vendor holding people's logins. Costs a viewer we build and maintain (keyboard, scroll, selects, pop-ups). *Chosen by Jaime, 2026-12-15.*
- **2. A rented remote browser** (Browserbase, Steel, Hyperbrowser): the agent's Playwright connects to the vendor's browser over CDP, and the vendor gives an embeddable live view and, later, saved sessions. Little code, scales by itself, but a third party sees every page the agents open and every login typed, EU residency is unverified, and it is paid by the browser-minute. *Later, as plan B.*
- **3. Remote desktop (VNC).** A headed Chromium on Xvfb with x11vnc and noVNC in a WebView. It needs the same relay as 1, a heavier image, and on a phone it shows a tiny desktop with poor keyboard handling. *Rejected.*

## Design

### 1. One browser, two drivers

Today Claude Code starts Playwright's MCP server, which launches Chromium itself (`apps/runner/src/browser.ts`, `--isolated`). For a live view the runner needs its own handle on the same browser:

- **The runner (root) launches Chromium** for a run with `browser`: headless, `--no-sandbox` as today, a debugging port on 127.0.0.1 only (built with a port: a pipe has one reader, and Playwright and the streamer both attach), and a fresh profile directory deleted when the run ends (same isolation as `--isolated`: nothing reaches the next run).
- **Playwright's MCP server attaches to it** (`--cdp-endpoint`) instead of launching its own. The agent's tools don't change: still `mcp__playwright__…`.
- **The live-view streamer** is a module of the runner, as root, attached to the same browser over CDP. It is idle until a hand-off opens.

### 2. The agent asks: `necesito_persona`

- A new tool, served by the runner on the `ghostaff` MCP server it already writes, only to runs with `browser`. Input: `motivo` (one line the person reads, ≤ 200 characters, e.g. «Inicia sesión en Mercor para enviar tu candidatura») and optionally `que_hacer` (what «done» means, ≤ 500).
- **It blocks** until the hand-off ends and returns one of: `hecho` (the person tapped «Listo»), `cancelado` (they tapped «No puedo», with an optional line of why), `caducado` (nobody came in time), each with the page's URL and title at that moment.
- **A login serves the rest of the run:** after `hecho`, the agent may send several applications on that portal in the same run (both Mercor offers) without asking again. Nothing of it survives the run. A blocked tool call costs no tokens: Claude Code is waiting on a tool result.
- **While it is open, the agent cannot touch the browser.** Claude Code can send tool calls in parallel, so the runner sits between Claude Code and Playwright's MCP server (a thin stdio pass-through) and refuses any browser call while a hand-off is open: «La persona tiene el navegador».
- **One hand-off at a time per run**, and at most 6 per run (builder's call, marked), so a looping agent can't page someone all afternoon.
- **Deadlines** (builder's call, marked): **10 minutes** for the person to open it after the push, then **15 minutes** of control from when they open it, extended while they are active (an input in the last 2 minutes). Past either, `caducado`. The agent's timeout (`agents.timeout_seconds`) and the MCP call's own (the server's `timeout` in the run's MCP config) must exceed the longest hand-off; the runner sets the latter.
- **The prompt** of a run with `browser` gains a paragraph: when a page needs a login, a code you cannot read, or a CAPTCHA, call `necesito_persona`; never type a password; if it comes back `caducado` or `cancelado`, follow your instructions for what a person must finish.

### 3. The engine: who, and where it shows

- **`POST /runs/:id/handoffs`** (runner, ID token + nonce, like every run call): opens a hand-off. The engine checks the run works and has `browser`, writes a `browser_handoffs` row (id, org, agent, run, person, `motivo`, status `waiting|live|done|cancelled|expired`, deadlines, who joined), and returns the hand-off id plus what the runner needs to join the relay.
- **Who is asked:** the person behind the run: who wrote the chat message that launched it, or who answered the decision that woke it (Empleo's «Enviar»). For a run with nobody behind it (a timetable's, a wait's), only the person the agent answers to (`agent_person`: its own, or for a helper the person at the top of its chain). With nobody set, no hand-off: the tool answers `cancelado` at once and the work goes to «Para terminar tú». Never the owners as a fallback: a login is one person's own account (Jaime, 2026-12-15). Only that person may join.
- **Quiet hours:** from 22:00 to 08:00 in the person's time zone (the phone's, as the daily push uses) no hand-off is pushed: the tool answers `cancelado` at once with the reason «fuera de horario», the work goes to «Para terminar tú», and the morning's daily push names what waits (Jaime, 2026-12-15).
- **Where it shows:** the engine posts a message in the agent's chat for that person, with no model run, the way an outside aviso does today (`outsideAvisos.ts`). The message carries a `navegador` part: the reason, the time left and an «Abrir navegador» button. The push is written by `open_browser_handoff` for that person alone, at once, titled with the agent's name and «Te necesita» (built that way, rather than through the `te_necesita` level, so no follower is told); as always, only names travel in the payload. The card updates with its status: «Abierto en tu móvil», «Hecho», «Caducado».
- **Status** is in the database, so the runner, the app and the tick read one truth. The tick closes any hand-off past its deadline whose run stopped reporting, as `expired`.

### 4. The relay

The runner takes no inbound connection, the engine runs up to 3 instances (`scripts/deploy-engine.sh`) and cuts a request at 900 s, and Cloud Run's session affinity is best-effort. So the runner's connection and the phone's must meet somewhere any instance can reach.

- **The bus: Supabase Realtime, private broadcast channel `handoff:<id>`** (builder's call, marked). It is already the platform's database, in Frankfurt (EU), and it authorises private channels with row-level security on `realtime.messages`. Neither the runner nor the phone needs an engine instance to stay up, and there is no pairing to get wrong.
  - The **runner** joins with a token the engine mints for that hand-off only (a short-lived JWT whose claims name the channel; root holds it, never `agente`).
  - The **phone** joins with its own Supabase session; the channel's policy lets in only the hand-off's person, while it is `waiting` or `live`.
  - **Frames** go runner → phone as JPEG (quality ~60, at most ~5 frames a second, only when the page changes: the screencast says when it repaints, and the runner sends a screenshot taken then, as the screencast's own frames have one pixel per CSS pixel and look blurred on a phone, 2026-12-30). **Input** goes phone → runner. Broadcast messages are not stored.
  - *Check before building:* the plan's Realtime limits (payload size, messages per second per project, concurrent channels) against those numbers. If they don't fit, the fallback is engine-held WebSockets meeting over a Memorystore Redis pub/sub in the EU region: more infrastructure, same protocol.
- **Rejected for the relay:** engine WebSockets alone (instances can't be addressed, and 900 s cuts a session); WebRTC peer to peer (Cloud Run's NAT needs a TURN server, new infrastructure, and the phone↔runner path is hard to authorise).

### 5. The live view (app)

- **A full-screen screen** `navegador/[handoff].tsx`, opened from the card or the push: the page fills the screen, with one bar on top with the reason, the time left and **«Listo»** (main action), plus a quieter «No puedo». The web app gets the same screen.
- **The page is sized to the phone while the person drives it.** On join, the phone sends its viewport (CSS width × height, device scale). The streamer applies `Emulation.setDeviceMetricsOverride` and touch emulation, so the portal renders its mobile layout and the person sees a normal mobile page, not a shrunk desktop. On «Listo» the runner restores the agent's viewport.
- **Input:**
  - Taps and long-presses → `Input.dispatchTouchEvent` at the page's coordinates (the frame is shown 1:1 with the emulated viewport, so no scaling maths beyond the device scale).
  - Scroll → touch drags (or `Input.synthesizeScrollGesture`), with the frame following.
  - **Typing:** when the page focuses an editable element (the streamer watches focus over CDP), the app raises the phone's keyboard on a hidden native input and sends text with `Input.insertText` (accents, emoji, autocorrect and password managers work), plus key events for Enter, Backspace and Tab. The input keeps its text until the keyboard closes and only what each key changed is sent ([why](../../incidents/2026-12-30-typing-repeated-in-the-agents-browser.md)). The app asks the page whether the field is a password so the phone's keyboard behaves accordingly.
  - **Selects and pickers:** headless Chrome doesn't paint a `<select>`'s pop-up, so the streamer, on a tap on a `<select>`, reads its options and the app shows them as a native list; the choice is set in the page with its `change` event. Date and time inputs the same way, typed by their digits: a calendar is slow for a birth date (built 2026-12-30; week and colour inputs left out). A file input is refused («Esto lo hace el agente»).
  - **New tabs and pop-ups** («Entrar con Google» opens a window): the streamer follows every page target (`Target.setAutoAttach`). A new one becomes the one shown and a closed one hands back to its opener. Built 2026-12-30 with `Target.setDiscoverTargets`, and with «Cerrar» for the new window instead of a tab switcher: portals open one, use it and close it.
- **Codes and magic links by mail:** a portal that mails a code is typed by the person. One that mails a link must be opened in the agent's browser, not the phone's: the view has a small «Pegar enlace» that navigates the tab to a pasted URL of the same site (built 2026-12-31: https only, the site of any window open there; a link that goes through a mail tracker's own domain is refused, and the person is told). (An agent that may read the mailbox can also fetch the code itself, as Empleo does for Greenhouse.)
- **One viewer at a time.** Opening it on a second device takes it over, and the first shows «Abierto en otro dispositivo».

### 6. Security and privacy

- **The button is not a secret.** It opens the hand-off by id, and the engine and the channel's policy check that the signed-in person is its person and that it is still open. A forwarded link opens nothing for anyone else. A hand-off is joinable only while `waiting`/`live`; after that it is dead.
- **Nothing recorded:** frames and keystrokes are never written to logs, the transcript, the outbox or storage. The engine logs events only (opened, joined, input count, ended, outcome). The streamer's own messages are outside Claude Code, so they never enter the transcript.
- **The agent never sees a password typed:** it can't act during the hand-off, and before the tab goes back the runner empties every password field that still holds something (`streamer.ts`). Anything else the person typed and the page did not submit (a code in a text field) stays on the page the agent gets back ([architecture.md](../../architecture.md#known-gaps)). After it, Playwright's snapshots are part of the transcript. The agent does see the logged-in page, which is the point.
- **What the agent could reach afterwards:** the session cookies live in that run's browser until the run ends and its profile is deleted. A page's hidden instruction could still try to misuse the logged-in session within the run. That is the same risk as any logged-in browser, bounded by the run, and the agent's existing rules (a page's text is data, never orders) still hold.
- **Isolation:** the hand-off belongs to the run's organisation (invariant 1). Channel names carry a random id, the policy checks the organisation and the person, and the runner's token is minted per hand-off.
- **EU:** frames and input pass only through Supabase (Frankfurt) and our runner (invariant 2). The push carries names only.

### 7. Empleo, the first user

- Its instructions (Jaime's record, `agentes/empleo/AGENTS.md`, changed by people) say: on a login or a CAPTCHA, in a run where he approved sending, call `necesito_persona`. On `caducado`/`cancelado`, the application goes to «Para terminar tú» as today. Never a hand-off to log into LinkedIn: the platform can't tell, so the instructions forbid it (browser-on-the-runner.md's non-goal).
- It groups its sends by portal, so one login covers every application to that portal in the run.
- **Accounts that don't exist yet** (Mercor, Braintrust, Arc): creating one is also a hand-off, as long as the person does it. Mercor's AI interview and Autostep's video stay outside this: they are his, not a form.
- `portales.md` records which portals now pass by hand-off and which still stop (e.g. a sign-in Google refuses in an automated browser), so the «¿Aplico?» card warns accurately.
- The weekly funnel (`trabajo/embudo.md`) gains a column for applications sent through a hand-off.

## Slices

1. **The pipe, end to end, for one tab:** the runner launches Chromium and Playwright attaches to it; the browser gate; `necesito_persona` and its deadlines; `browser_handoffs`, the card and the `te_necesita` push; the Realtime channel with its policy and the runner's token; the app's screen with frames, taps, scroll, text and «Listo»/«No puedo». Tested with a run that opens a test login page on beta, hands off, and reads «logged in» after «Listo».
2. **Real portals:** selects and pickers, new tabs and pop-ups, «Pegar enlace», mobile viewport tuned, the web app's screen, takeover by a second device, the tick closing orphans. Tried by Jaime on Ashby with a CAPTCHA and on one login portal.
3. **Empleo uses it:** its AGENTS.md (by Jaime), `portales.md`, the funnel's column.

## Decided by the builder (marked so Jaime can check)

- Deadlines: 10 min to open, 15 min of control extended while active; at most 6 hand-offs per run.
- The quiet hours' exact window (22:00–08:00) and that they reuse the daily push's time zone.
- Supabase Realtime private broadcast as the relay; Redis pub/sub as the fallback.
- The runner launches Chromium and Playwright attaches over CDP (rather than the streamer attaching to Playwright's browser).
- The browser gate as a stdio pass-through in the runner.
- Tool name and inputs (`necesito_persona`, `motivo`, `que_hacer`) and the three outcomes.
- ~5 fps JPEG at quality ~60, sent only on change.
- The card lives in the agent's chat (posted like an outside aviso), not in Decisiones: it is urgent and expires in minutes.
- A login lasts the rest of the run; «No puedo» takes an optional reason.
- The app's screen ships as JavaScript (over-the-air update) unless the hidden keyboard input needs native code; a phone without the screen sees the card's text and «Ábrelo en la web» instead.

Calls made while building slice 1:

- **Realtime limits were measured locally, not on beta.** Frames were measured with a local Chromium, the limits read from Supabase's public documentation and the probe run against the local Supabase stack; the beta probe moved into the acceptance on beta. Reaching beta's secrets and landing on `develop` are not the builder's to do alone.
- **Control extends, never shortens.** While the person is active, the polled `control_until` becomes the later of itself and 2 minutes from now, capped at 30 minutes from joining. The longest hand-off is then 40 minutes (10 to open, 30 of control), so the runner gives the `ghostaff` server a `timeout` of 45 minutes in the MCP config of a run with `browser` (`MCP_TOOL_TIMEOUT` alone was not enough: Claude Code also drops a call to an HTTP server silent for 5 minutes).
- **The runner reads the wire protocol from `@ghostaff/shared`**, which it already depends on, rather than keeping a copy and a test that they match: one source per fact. The tool's description keeps its own copy of the prompt line's first sentence (`HANDOFF_LINE` in the engine), as the runner does not depend on the engine; a comment names the twin.
- **A closed channel is reported, not reopened.** Realtime's client rejoins on its own after an error or timeout, so a `closed` channel means the token or the hand-off ended; it goes to the run's trouble handler and the stream ends at the next poll.
- **The phone re-sends `hello` every 2 seconds until a frame arrives, on joining and on every SUBSCRIBED (a rejoin).** The desk may hold the runner up to 30 seconds while a browser call finishes, and a `hello` sent in that time would be lost, as can any broadcast; the side that knows it has no frame is the cheapest place to repeat it. The runner, for its part, stops counting a frame unacknowledged for 3 seconds, so a lost `seen` never freezes the stream.
- **Known gaps, left out of slice 1** because it proves the login path: what the person typed outside a password field staying on the page the agent gets back. It is in [architecture.md](../../architecture.md#known-gaps).
- **The Vercel web-guidelines review of the screen** runs once, over the whole branch, as a cross-screen check; any polish it finds is a later fix.

## Open before beta (for the land step)

Not done: each one needs Jaime's go or a real device.

- **`SUPABASE_JWT_SECRET`** per project in Secret Manager, with the engine's service account allowed to read it, then the engine redeployed.
- **Hosted Realtime must let the role `browser_relay` in.** Beta's Realtime does accept HS256 tokens signed with the legacy secret (checked 2026-12-27 with the anon key: a valid one is judged by the policies, a bad signature is a `JwtSignatureError`). Still to see there: a join as `browser_relay` itself. Until 2026-12-27 every hand-off on beta failed before that, because the runner subscribed before its token was set and joined as `anon` (`relay.ts`).
- **The Free plan's 100 messages a second** fits one or two hand-offs at a time; 20 at once need Pro (or the Redis seam).
- **A pass on a real phone:** frame flicker, fast typing, and Backspace on Android.
- **Acceptance on beta** (Task 13's steps 3 and 4): two hand-offs (a canary typed and left unsent, then a real login), a third left unopened that ends `caducado`, the cost of the turn after a long hand-off, and the frame sizes seen, written here.

## Left to the builder

- Pipe vs. port for CDP, and how the runner and Playwright share it.
- Frame encoding details, back-pressure when the phone is slow, and reconnection after a dropped network.
- How Supabase's broadcast authorisation is set up for a runner that isn't a signed-in user.
- The exact prompt paragraph, and the card's and screen's words (Spanish, plain).
- Whether `agents.timeout_seconds` defaults must grow for agents with `browser`.
- Prompt cache: after a long hand-off the next turn rereads the context without cache. Measure the cost on a first run.
- Telemetry: hand-offs opened, joined, done, expired, per agent, for Dirección's review.

## Risks

- **Google sign-in refuses automated browsers** («This browser or app may not be secure»). Portals that only offer «Entrar con Google» may not pass; email and password, or a mailed code, do. Recorded per portal (Empleo's `portales.md`).
- **reCAPTCHA may still score the session as a bot** after the person solves it. If so, that portal stays in «Para terminar tú». No evasion is added. It happened with Ashby (2026-12-27).
- **SuccessFactors (Suntory) went back to an empty sign-in twice** (2026-12-28). Tried on 2026-12-31 on its public page, without sending: the email and the password go in as typed and the button is enabled, once its cookie notice, which covers the form, is answered. The likely cause is the repeated letters fixed on 2026-12-30, which would make the password wrong; only a real sign-in confirms it.
- **Realtime limits** (checked 2026-12-19; decision: Realtime). Largest measured frame (390×844, scale 2, JPEG q60, three login pages): 50,368 base64 characters (~49 KB; 2× = ~100 KB). Supabase's documented limits ([Realtime limits](https://supabase.com/docs/guides/realtime/limits)): broadcast payload 256 KB on Free and 3,000 KB on Pro (fits both); messages per second 100 on Free and 2,500 on Pro; 200 / 10,000 concurrent connections. At 5 frames a second, 20 hand-offs at once are 100 frames/s: that needs Pro (or the Redis seam); one or two at a time on Free is fine. Probed on the local stack (not beta): a private channel `handoff:<uuid>` with a custom role `browser_relay` JWT (HS256, `handoff` claim, policy comparing the topic with the claim) joins, delivers a 100 KB frame in under 10 ms and 600 of 600 frames (50 KB, 10 a second for 60 s); the same with role `authenticated` plus the `handoff` claim; a JWT for another hand-off is refused. Both projects are in Frankfurt. Beta's JWKS lists one ES256 key, and its Realtime still accepts the legacy HS256 secret (2026-12-27). **Still open:** beta's Realtime node and plan are unchecked. Prod's hostname did not resolve on 2026-12-19 (project probably paused).

## Answered by Jaime (2026-12-15)

1. **Who gets the call when the run has nobody behind it:** only the person the agent answers to; never the owners as a fallback; with nobody set, no hand-off.
2. **At what hours:** not at night. From 22:00 to 08:00 the hand-off is skipped and the work waits in «Para terminar tú» for the morning.

## Later (ideas, not now)

- **Saved sessions per portal** (Jaime's option B, 2026-12-15): keep a login after a hand-off, encrypted in the vault per organisation and person, loaded into the next run's browser. It reverses browser-on-the-runner.md's non-goal, so it needs its own decision. Proposal: [saved-portal-sessions.md](../ideas/saved-portal-sessions.md).
- **Sending from the person's own device** where the portal refuses the runner's browser (Ashby): [finish-on-your-device.md](../ideas/finish-on-your-device.md).
- A read-only live view of any run's browser («ver qué hace»).
- A rented browser (approach 2) if the viewer proves too costly to keep.
