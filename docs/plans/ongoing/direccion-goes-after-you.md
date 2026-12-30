# Dirección goes after the person: the interview, check-ins, and proposing a way in

**Priority:** high — step 4 of [direccion-knows-you.md](../ideas/direccion-knows-you.md). Jaime (2026-11-30): people «no saben lo que quieren»; Dirección has to lead them towards what it still lacks
**Gate:** none
**Next:** land PR 4 (growth, `feat/direccion-growth`: built, see «How the level is counted»), then the beta checks. PRs 1–3 landed: #177, #180, #181

## What Jaime wants (2026-11-30)

- **The interview.** In a space's first days Dirección asks, one question at a time: what the person does, what they use every day, whether they wear a band, what they want from Ghostaff. Answered by voice note or text. The answers go to the space's memory and become **a map of which ways in fit this person**.
- **Check-ins, off by default.** Offered in the interview and kept in Ajustes. The person picks **from a catalogue** what to be asked and when («¿Qué has hecho hoy?», «¿Qué te preocupa?», «¿Algún gasto?», «¿Cómo has dormido?»…). Each one is a routine of Dirección's with a push, answered by audio.
- **Proposing a way in when it pays off**: one at a time, the benefit in one line and a guided way to do it, **never again after a no** («si conectas el correo, cada mañana te digo qué pide respuesta»). Includes putting «Nota de voz a Dirección» on the iPhone's Action button (step 3, built in parallel: a Control Center control and an App Shortcut that open `ghostaff://nota-de-voz`).
- A company space likely gets the interview too, interactive and by voice (open question 1).

## What exists today (develop, 2026-12-01)

- **Dirección's first words**: an empty chat makes the agent introduce itself to whoever opens it (`answerWaiting` → `introTurn` in `apps/engine/src/chat.ts`): «preséntate… propón una primera tarea… termina con una pregunta». Nothing after that: Dirección speaks only when spoken to, or on a routine.
- **Filing**: Dirección files every photo, file, link and voice note passed to it, and the engine's `filingNote` makes sure it notices ([direccion-files-everything.md](../../decisions/direccion-files-everything.md)). A personal space's memory is the memory about the person.
- **Routines** ([agent-routines.md](agent-routines.md)): `agent_routines` (instruction, weekdays or day of month, hour), fired by the tick (`apps/engine/src/routines.ts`), answered as a chat turn in the agent's chat (`answerRoutine`), `SIN NOVEDAD` leaves nothing. Created from the app or proposed by an agent with `settings_create_routine` (a card an owner approves). At most 10 per person.
- **Pushes**: a finished agent message queues a push to everyone who follows that chat and has a phone (`messages_notify`, `follows_thread`). So a routine's question already reaches the phone; the tap opens the chat, where the mic is.
- **One chat per agent, shared** by everyone who sees it ([group-chat-per-agent.md](../../decisions/group-chat-per-agent.md)). In a company space, Dirección's chat and its pushes are the whole team's.
- **Ways to connect**: `ask_for_account` (a «Conectar» card, [connector-in-chat.md](../../decisions/connector-in-chat.md)); guides for access with no button ([guided-access.md](guided-access.md)); Whoop in `packages/shared/src/health/`; the share sheet (iOS).

## Design

### Approaches for the interview

- **A. Prompt only** — Dirección's lines say «in the first days, interview them». Cheapest, but step 2 showed what a judgment left to the prompt does (one note filed across all of beta); nothing knows where it stopped, so nothing can resume it.
- **B. Scripted by the engine** — fixed questions the engine posts one by one. Reliable, but deaf: it can't ask «¿qué pulsera?» after «sí, llevo una», nor skip what the person already said.
- **C. Topics in the database, questions by the model (recommended)** — the engine keeps which topics are covered and nudges; Dirección writes each question in its own words, with what it already knows. Like `filingNote`: the model understands, the engine makes sure it can't forget.

### The interview (C)

- **Topics** are fixed per kind of space (`packages/shared/src/interview.ts`):
  - Personal: `oficio` (a qué te dedicas, cómo es tu día), `herramientas` (dónde te llega todo cada día: correo, calendario, WhatsApp, notas, apps), `vida` (lo que te importa fuera del trabajo: dinero, casa, gente, deporte o salud, whatever the person brings up), `objetivo` (qué quieres de Ghostaff), and last `preguntas` (offers check-ins). **Dirección is generic** (Jaime, 2026-12-01): no topic or example leans on one kind of person; a band is one possible answer, not a question of its own.
  - Company (if open question 1 is yes): `empresa` (qué hace, quién la forma), `herramientas` (correo, facturación, tienda, redes, dónde está la información), `rutina` (qué se repite cada semana), `objetivo`.
- **State**: `space_interviews` (one row per space): `status` `open | done | declined`, `covered text[]`, `nudges int`, `last_asked_at`, timestamps. Row-level security: members read their space's row; the engine writes it.
- **Start**: in a new space, Dirección's first words are the interview's opening (who it is, why it asks, and the first question) instead of «propón una primera tarea». Spaces that already exist get it once, as a question («¿Te hago unas preguntas para conocerte?»), the next time someone opens Dirección's chat (open question 3).
- **During**: while it is `open`, Dirección's turns in its own chat carry one engine line, like `filingNote`: «[Ghostaff: entrevista en curso. Falta: vida, objetivo. Contesta primero a lo que te pidan; después, una sola pregunta del tema siguiente.]». Dirección gets one tool, `entrevista(cubiertos?, terminar?)`, to mark topics covered (also those the person answered unasked) or end it («ya está», «déjalo»). The answers are filed like everything else.
- **The map of ways in**: each topic's answer, besides the memory, marks which ways in fit (`ways_in`, below): Gmail every day → `correo`; meetings → `calendario`; an iPhone → `compartir`, `boton_accion`; a band, if they mention one → `pulsera`.
- **Resume**: someone writes → the line is there, and Dirección goes on after answering. Silence → the tick asks the next question once a day, at most 3 days in a row, in the morning of the space's zone; then it stays open and quiet until someone writes.
- **End**: all topics covered, or the person ends it. `declined` and `done` never come back by themselves; «Hazme la entrevista» in the chat restarts it.

### Check-ins (personal space, see open question 2)

- **A catalogue** in `packages/shared/src/checkIns.ts`, each with its question, the default timetable and Dirección's instruction (open question 4 settles the list):

  | Key | Question | Default |
  |---|---|---|
  | `dia` | ¿Qué has hecho hoy? | de lunes a viernes, 21:00 |
  | `semana` | ¿Qué quieres sacar esta semana? | lunes, 9:00 |
  | `preocupa` | ¿Qué te preocupa? | domingos, 20:00 |
  | `gastos` | ¿Algún gasto? | cada día, 21:30 |
  | `sueno` | ¿Cómo has dormido? | cada día, 9:00 |
  | `entreno` | ¿Cómo va el entreno? | lunes, miércoles y viernes, 20:00 |

- **Each check-in is a routine of Dirección's** with a new column `agent_routines.check_in` (a catalogue key, unique per space and person). Nothing new on the tick: it fires, Dirección asks the question in one or two lines (with what it knows: «ayer dormiste 5 h; ¿hoy?»), the push goes out, and the person answers by voice note in the chat; Dirección files it.
- **Turning one on**: in the app, «Preguntas de Dirección» in the space's tab (Empresa / the personal space's tab): the catalogue with a switch and the hour of each, off by default. Through Dirección (rule 6): `settings_create_routine` takes an optional `check_in`; in the interview's last topic Dirección offers two or three that fit what it learnt, and the card is the routine's usual approval card.
- **What the person sees in the chat**: the line above the question reads «Pregunta de Dirección» instead of «Tarea programada · …».

### Proposing a way in

- **A catalogue of ways in** (`packages/shared/src/waysIn.ts`), only those that exist when this lands: `compartir` (share sheet, iOS), `boton_accion` (the voice-note control on the Action button or Control Center, iOS, after step 3), `pulsera` (Whoop), `correo` and `calendario` (Google), `preguntas` (check-ins). Later steps add theirs (`reenvio`, `whatsapp`). Each has: where it applies (platform, space kind), how it is done (a connector, or fixed steps), and how it is known done (a connection exists, or the person says «Ya está»).
- **State**: `ways_in` (per space and way): `fits` (from the interview or the conversation), `offered_at`, `answer` `yes | no | null`, `done_at`. Row-level security; the engine writes.
- **The tool**: `proponer_entrada(entrada, beneficio)`, Dirección only. The engine refuses, with the reason Dirección reads: a way already done, one the person said no to (ever), another proposal still unanswered, or one made less than 3 days ago. The reply carries a card (`WayInPart`): the benefit in one line, written by Dirección for this person; «Vamos» and «No, gracias».
- **«Vamos»**: a connector way opens its usual connect flow; a way with fixed steps opens a short sheet of steps (for the Action button: Ajustes → Botón de acción → Controles → «Nota de voz a Dirección»; on an iPhone without the button, the Control Center), ending in «Ya está». A connection, or «Ya está», marks it done.
- **«No, gracias»** stores the no; the tool never offers it again. The prompt says when to propose: when the conversation shows the benefit (they mention a mail they lost → `correo`), at most one per reply, never in the middle of the interview's questions.

### Prompt

Dirección's lines (`DIRECTION_LINES`) gain one paragraph: you lead the person towards what you lack, one thing at a time, by what they gain; the interview and proposals have their tools; never insist after a no.

### Dirección grows as you answer (Jaime, 2026-12-01)

Jaime: «gamificar la respuesta a estas preguntas… que tu agente vaya creciendo según tú contestas… tiene que ser muy fácil contestar y tienen que dar ganas». Mocks: [Dirección crece contigo](https://claude.ai/artifact/S2duYNZWKN4mFkuwH46vni) (the interview, levelling up, the push, answering, «lo que sabe de ti»).

Taken (Jaime, 2026-12-01, on the mocks):

- **Dirección levels up by what it knows of you**, not by points: answers, things sent to it and ways in connected. The count is the notes in the space's memory and the ways in done, so it is real and can't be farmed by tapping.
- **Each level unlocks something Dirección does for you** (the morning brief, what in the mail needs an answer, warnings when something clashes): the level is a promise of work, like the autonomy ladder ([app-design.md](app-design.md) decision 10). The next level names what gets it there, usually a way in («conecta tu correo»): the third piece of this plan becomes the game's next step.
- **Answering costs one tap**: quick answers on the push (iOS notification actions) and on the question in the chat; voice to say more. When several answers can be true at once, Dirección says so (`varias`) and the person marks them and sends them together, with what they write in the box (a voice note goes right after them). The box to write or record is always there, so the answers never include «Otro» (Jaime, 2026-12-02).
- **Every answer gets something back**: a fact, a warning, a proposal. The «+1» and the week's dots go after it, small.
- **Never scolds**: the week shows, there is no lost streak and no guilt push (app-design.md decision 28: the ghost never nags).

Alternatives weighed: a streak first (Duolingo: strong habit, but it turns Dirección into a nag and rewards answering, not telling), and the ghost changing look per level (delightful, but needs new 3D work from Berto; can come on top later).

### Two measures, the same in every space (Jaime, 2026-12-01)

Jaime: «el objetivo de ambos es automatizar, pero para eso necesitamos datos; quizás hay dos gamificaciones: lo que sabe de ti y cuánto está automatizando». This replaces «one mechanic, two measures» below: the two measures are the same in a personal space and a company, and only what fills them differs.

- **Lo que sabe** (the data): notes in the space's memory, interview answers, things sent to it, ways in connected. Personal: about the person; company: about the company.
- **Lo que hace solo** (the automation): routines and check-ins running, agents hired below Dirección, decisions it may take alone (rules signed, the autonomy ladder), work done without anyone asking.
- **The first feeds the second**: what Dirección learns turns into a proposal to automate («ya sé que facturas por Gmail: ¿te preparo cada lunes las pendientes?»). Proposing a way in (piece 3) is how «sabe» grows; proposing a routine is how «hace solo» grows.
- How each is shown: decision 8 below (two bars on «Lo que Dirección sabe de ti», one level from both).

### How the level is counted (PR 4, 2026-12-30; the weights are Claude's proposal, waiting for Jaime's word)

- **Everything counts one**, and only what is there now: `space_growth` counts it, `growth.ts` makes it bars and a level. No stored points, so nothing to farm and nothing to keep in step.
  - **Lo que sabe:** notes in the space's memory (the interview's answers and what is sent to Dirección end up there), outside accounts that work, ways in someone did by hand.
  - **Lo que hace solo:** agents besides Dirección, scheduled tasks and questions running, kinds of decision an agent takes without waiting.
- **Each step of a bar takes one more thing than the last** (1, 3, 6, 10…), and the level is one plus the steps of both. So the first things show at once, and a long memory alone doesn't run away with the level.
- **Each person counts what they may see**, so two members of a company may read different levels: a number never tells of an agent hidden from them.
- **Where:** the two bars are on top of «Cerebro» (`/empresa/memoria`, «Lo que sabe Dirección» in Empresa), which already is the screen of what Dirección knows, not on a second one. The mark on its ghost in the chat and the «+1» line open it.
- **Hiding it** is each person's, in all their spaces: «Nivel de Dirección» in Tu cuenta, or asking Dirección (`settings_show_growth`).
- **Left out:** «work done without anyone asking» (it only grows with time, so it would level up by waiting), the level-up sheet and what each level unlocks (they need Jaime's list of promises), and quick answers on the push (native).

### A person and a company grow differently (Jaime, 2026-12-01, open)

Jaime: the mocks lean too much on him; another person may not want Dirección like that, and a company is a different game: «un agente que sube de nivel según los subagentes creados, las rutinas, las decisiones, las tools que se le mete». Proposed (PR 4, waiting for his word):

- **One mechanic, two measures.** Dirección has a level in every space; what raises it depends on the kind of space.
  - **Personal:** what it knows of you (notes in memory, answers, ways in connected), as in the mocks.
  - **Company:** what the team does without you: agents hired below Dirección, routines running, decisions answered and rules signed (the autonomy ladder, app-design.md decision 10; Jaime's own proposal of 2026-11-15 in gamification.md), tools connected, people invited. Each level unlocks or names the next real step («conecta la facturación y Finanzas te cierra el mes»).
- **Never forced.** The interview takes «Ahora no» and never comes back by itself; check-ins are off by default; the level is shown quietly (no pushes of its own), and a switch in Ajustes hides it, which Dirección can also change (rule 6).

## Rejected

- **Check-ins as push-only questions outside the chat.** The answer must reach Dirección's chat to be filed and seen in context; a push that opens the chat does that with what exists.
- **The interview as a form or a screen.** Jaime asked for an interview by voice, in the chat.
- **Leaving «never twice after a no» to the prompt.** It is a promise to the person: the engine keeps it.

## Decisions (Jaime, 2026-12-01, «Sí, empieza» to the recommendations)

1. **Company spaces get the interview from day one**, with company topics, in Dirección's chat (the whole team reads it; anyone can answer).
2. **Check-ins only in personal spaces** in this plan: Dirección's chat in a company is shared and its pushes reach everyone who follows it. Company check-ins wait for a private chat with Dirección («Sobre ti», agent-memory.md).
3. **Existing spaces are offered the interview once**, the next time Dirección's chat is opened.
4. **The catalogue is the six above**, generic ones first.
5. **Resume**: a morning nudge at most 3 days in a row, then quiet until someone writes.
6. **Dirección is generic**: no topic or example leans on one kind of person (wearables are one answer among many).
7. **Gamification: Dirección grows by what it knows of you** (above), with one-tap answers and something back after every answer.
8. **Two bars, one level** (Álvaro, 2026-12-09, /advance decision 13): Dirección's ghost carries only a small level mark; tapping it opens «Lo que Dirección sabe de ti» with two bars, «Lo que sabe» and «Lo que hace solo», explaining where the level came from. Every answer or automation raises the single level, and the «+1» line names which bar moved. Not two rings round the ghost, not two levels.

## PRs

1. **The interview, with one-tap answers**: `space_interviews` + pgTAP; `interview.ts`; the opening, the turn line, `entrevista` (marks topics, ends, and attaches up to 5 quick answers to the question); the quick answers drawn under Dirección's message (a tap sends that text); the tick's nudge; tests; checked on the local stack (simulator) with a real model.
2. **Check-ins**: `agent_routines.check_in` + pgTAP; `checkIns.ts`; `settings_create_routine` with `check_in`; «Preguntas de Dirección»; the chat line; quick answers on the question; the interview's last topic offers them.
3. **Ways in**: `ways_in` + pgTAP; `waysIn.ts`; `proponer_entrada`, `WayInPart`, the steps sheet; the interview marks what fits.
4. **Growth**: the level from what Dirección knows (memory notes, ways in done); the level-up sheet; «Lo que Dirección sabe de ti»; the «+1» line; quick answers on the push (iOS notification actions).

## Tasks

- [x] Jaime's OK on the design and the open questions (2026-12-01)
- [x] PR 1: the interview, landed with `pnpm pr:land` — ghostaff-ai/app#177 (merged 2026-12-02); checked on the local stack on the web with a real model (opening, one-tap answers, progress in the header, the ending with a summary and the Google card, the offer to an existing space). Not checked: the iPhone simulator (its app is a release build and the disk was full for a native build), a voice note as an answer, the morning nudge firing for real
- [x] PR 2: check-ins, landed — ghostaff-ai/app#180 (merged 2026-12-02). Two changes from the design above: Dirección proposes one with its own tool, `settings_create_check_in` (the catalogue's words, only days and hour), instead of a `check_in` field on `settings_create_routine`; and questions don't count towards the ten routines a person may have (the catalogue bounds them at six). Checked on the local stack on the web with a real model (turned on, fired at its hour with one-tap answers, a tap answered, asked for in the chat and approved, off/on keeps the hour). Not checked: the push on a phone, a voice-note answer
- [x] PR 3: ways in, landed — ghostaff-ai/app#181 (merged 2026-12-02). Ways: correo, calendario, whatsapp, compartir, preguntas; the Action button joins when step 3's control lands (one catalogue entry and its steps); Whoop stays out (no flow in the app). No `fits` column: Dirección judges the fit from what it knows, the engine keeps the promises (never one in place, never after a no, one every three days, one per reply, only to someone who wrote, never in the middle of the interview). Checked on the local stack on the web with a real model (proposed «Compartir desde cualquier app», «Vamos» opened its steps, «Ya está» left it done). Not checked: «No, gracias» on screen, the connection and WhatsApp hops on a phone
- [ ] PR 4: growth, landed
- [ ] On beta: a new personal space goes through the interview by voice notes and taps; a check-in reaches the phone and is answered from it; a proposal said no to never returns; Dirección levels up
