# The chat, as good as WhatsApp

**Priority:** high — people talk in Ghostaff the way they talk in WhatsApp, or they go back to WhatsApp (and Telegram)
**Gate:** blocked:two people try recording, files, the camera, typing and profile photos on two phones in the beta (recheck 2026-12-16)
**Next:** that check; then retire this plan. All four phases and profile photos landed (#99–#104)

Jaime (2026-11-26), after trying General on the web: «es feísima la interfaz». Days, times, emoji, replying to one message and files are missing; the audio box is ugly; holding the mic should record, and keep recording for a long note. «Revisa cómo es la interfaz de WhatsApp y haz una interfaz y mete funcionalidades igual de top». It covers General ([general-chat.md](general-chat.md)) and every chat with an agent ([group-chat-per-agent.md](../ongoing/group-chat-per-agent.md)): one set of components for both.

The drawn version he approved: [mockup in the session of 2026-11-26] — a chat with a day separator, time and ticks in every bubble, a voice note with its waveform and speed, a quoted reply, reactions, «1 mensaje sin leer» and «Álvaro está grabando un audio…»; the long-press menu (reactions row, Responder, Copiar, Reenviar a un agente, Fijar, Editar, Eliminar); and a locked recording with pause, plus the attach sheet (Documento, Fotos, Cámara).

## What WhatsApp does that we take (2026)

- **Bubbles**: yours right, theirs left, a tail on the first of a run, the time inside at the bottom right, ticks on yours (one: sent; two blue: read). In a group, the sender's name in its own colour on the first of a run.
- **Days**: «Hoy», «Ayer», the weekday within a week, then the date, as a pill between messages. «N mensajes sin leer» where you left off; a button to jump to the newest, with how many arrived.
- **Voice notes**: hold the mic to record, release to send; slide left to cancel; slide up to lock and record hands-free, with pause and resume, then send or bin. The bubble: play, a waveform you can drag along, the length, speed 1× / 1.5× / 2×, a dot until you have played someone else's note. No transcript in sight in General.
- **Replying and reacting**: swipe a message right to reply (the quote sits above the box and in the bubble; a tap on it goes to the original). Long-press: six quick reactions plus any emoji, and Responder, Copiar, Reenviar a un agente, Fijar, Editar (15 minutes), Eliminar («Se eliminó este mensaje»). An emoji button in the box.
- **Files**: a clip for documents and photos (several at once, with a caption) and the camera; photos inline with a full-screen viewer, documents as a card with name, type and size. Each chat's «Archivos, enlaces y documentos».
- **Presence and search**: «está escribiendo…» / «está grabando un audio…» in the header, a search in the chat, link previews.
- **Left out**: stickers and GIFs, status, calls, wallpapers, disappearing messages, polls, location, contacts.

## Decisions

Jaime, 2026-11-26 (all my picks):

1. **Four phases, one pull request each, in this order**: (1) the look and the audio; (2) reply, reactions, the message menu and emoji; (3) files; (4) presence, search and link previews.
2. **Files live per chat and in Empresa**: each chat's «Archivos, enlaces y documentos», as in WhatsApp, and Empresa › Archivos with everything from the chats the person may read. One store (a private bucket in the EU), which the agents read too.
3. **An agent writes in a bubble, like a contact**: on the left, with its ghost, its name, the time and its formatting (lists, bold), a wider bubble for long answers. It reverses team-chat.md decision 3 («agents flat») and the layout of its step 5; the ink text of step 5 stays.
4. **Hold to record** (Jaime's words, «si mantengo pulsado el audio se tiene que mantener pulsado para grabar uno largo»): it replaces voice.md decision 2 (tap to start, then send or cancel). A short tap says «Mantén pulsado para grabar».
5. **No transcript under a voice note in General** (Jaime). In a chat with an agent it stays one tap away, «Transcripción», since it is what the agent read.

My calls, stated so they can be undone:

- **Read ticks**: two blue ticks when everyone else in the chat has read your message, never who; one tick otherwise. It relaxes the rule in `follows_thread` that nobody learns another's read marks, to this one aggregate, as WhatsApp does in a group.
- **No new native module** in phase 1: the gestures (hold, slide, swipe) use React Native's own responder, as the decision deck does, so it ships over the air. The waveform comes from the recorder's metering, kept on the note (`VoicePart.waveform`, optional; older notes draw a steady one from their id).
- **The mic and send share the round button**, as in WhatsApp: the mic while the box is empty, send once there is text. It replaces the composer's mic beside send.

## Phase 1: the look and the audio (`feat/chat-look`)

- `components/chat/Bubble.tsx`: the bubble (side, tail on the first of a run, the sender's name and colour in a group, the time and ticks inside), used by people and agents alike.
- `components/chat/DaySeparator.tsx`, `lib/chat.ts` (`dayLabel`, `withDays`: the list with its separators and the unread divider).
- `components/chat/VoiceNote.tsx`: play, waveform (drag to seek), length, speed, the unplayed dot; no transcript in General; «Transcripción» behind a tap in an agent's chat.
- `components/chat/Composer.tsx`, `lib/hooks/useVoiceNote.ts`: one round button (mic or send); hold to record, slide left to cancel, slide up to lock; locked: timer, live waveform, bin, pause/resume, send; the recorder's metering kept as the waveform.
- Read ticks: `supabase/migrations/<ts>_read_ticks.sql`, `thread_read_by_all(thread)` (for each of the caller's own messages, whether every other reader has read it), and its pgTAP test.
- The scroll button with the count of new messages; the unread divider from the person's read mark when the chat opened.
- Jest for the day labels, the list with separators, the bubble's time and ticks, the composer's hold, slide and lock; the Maestro flows that tap the old mic or look for the old layout updated.

Phases 2 to 4 are written against that day's code when each starts.

## Progress (2026-11-27, all four phases and profile photos in `develop`)

- [x] Phase 1, [ghostaff-ai/app#99](https://github.com/ghostaff-ai/app/pull/99): bubbles for everyone (agents included), time and read ticks (`thread_read_by_all`), day pills, «sin leer», the scroll button; voice notes with waveform (`VoicePart.waveform`), seek, speed and the unplayed dot, no transcript in General; hold to record, slide to cancel or lock, pause.
- [x] Phase 2, [ghostaff-ai/app#100](https://github.com/ghostaff-ai/app/pull/100): long-press menu (six reactions and any emoji, Responder, Copiar, Reenviar a un agente, Fijar, Editar 15 min, Eliminar for everyone), swipe to reply with a quote snapshot, live reactions (`message_reactions`), a pinned message, the emoji panel; agents read quotes and forwards.
- [x] Phase 3, [ghostaff-ai/app#102](https://github.com/ghostaff-ai/app/pull/102): clip (Documento, Fotos, Cámara) and camera; the private bucket `documents` with plain keys; photos in the bubble and full screen, document cards; each chat's Archivos and Empresa › Archivos; agents see the photos they are asked about. `expo-document-picker` is a new native module: the next beta is a build.
- [x] Phase 4, [ghostaff-ai/app#103](https://github.com/ghostaff-ai/app/pull/103): «está escribiendo / grabando un audio» on a private Realtime broadcast per chat, search in the chat, link previews from public pages.
- [x] Profile photos, [ghostaff-ai/app#104](https://github.com/ghostaff-ai/app/pull/104) (asked for on 2026-11-26): each person sets theirs in Empresa › Tu cuenta › Tu foto (library or camera, and can remove it); the private bucket `avatars`, seen only by people who share an organisation (`can_see_avatar`, `member_avatars`); shown in the chats' bubbles, Personas and Empresa.

Álvaro, 2026-12-12, after using it («hay cosas que no hemos copiado bien de WhatsApp»), all my picks:

- **Sizes as designed on a phone.** NativeWind turned a rem into 14 points on iOS and Android (16 on the web), so every rem-based size was an eighth smaller there; `inlineRem: 16` in `apps/mobile/metro.config.js`. The composer goes past that: a 52-point row and round button, 26-point icons.
- **A reply opens the keyboard**: swiping a message, or «Responder», puts the cursor in the box (`focusKey`). An agent's message swipes too.
- **Bubbles fit their words**: the time floats on the last line when there is room (`StampRoom`), agents' replies included; on Android a wrapped text takes the width of its longest line (`HugText`), not the room it was offered.
- **The header opens the chat's info** (`app/(app)/info.tsx`), as a WhatsApp group's: who is in it and how each takes part (the agent answers everything; people write with «Hablar», read with «Ver»; another agent answers when @mentioned), files, notifications; for an owner «Quién puede» and removing the agent, which deletes its chat. Everyone in an agent's chat may see who else is (`agent_chat_members`); only owners change it. Since the same day an agent's chat opens its sheet instead, with all of this in it (agent-sheet.md, decision 7); `info.tsx` is General's. An agent can't be taken out of one chat alone: its chat is the agent's.
- **Stop an agent mid-answer** (Álvaro, 2026-12-12), as in the ChatGPT and Claude apps: while an agent's reply is being written, a round button to the left of the mic or send, a filled square, «Detener la respuesta»; the mic and send stay where they are. The reply ends at once with the words it showed, «Detenida» in muted text where a finished one says «Hecho», and the chat is free. The database ends it (`stop_reply`, `20261212800000_stop_reply.sql`): whoever may write in the chat may (`thread_level`), so it works whichever engine instance writes the reply, or none (a paused reply). The engine looks every 1.5 s (`STOP_CHECK_MS`, chat.ts), cancels the model's request or kills Claude Code (or gives up waiting for a Claude Code slot), so nothing more is spent; it writes nothing more into a stopped message (chatStore.ts), runs no tool after the stop, tries no other account and doesn't bring in an agent Dirección had asked for. Proposals: one still waiting in the stopped reply is rejected, and the database refuses a new one on it (`agent_actions_not_on_stopped`); before proposing, asking for an account, starting a guide or opening a decision the engine asks the database whether the reply was stopped. What the request had used by then (its input, its output so far) is recorded as an ordinary use of the account; a killed Claude Code reports no tokens, only its limits. The next turn reads the stopped reply ending in «[La persona detuvo esta respuesta aquí]». A paused reply stopped after the tick listed it is not answered again. A column, `messages.stopped_at`, not a new state: the reply stays «done», so every reader that takes a done reply as an answer keeps doing so, and an app built before shows it as a finished reply. A stopped reply sends no push. Not stopped here: a reply a run writes (an agent on our runner, launched with a nonce; an Órdago job), which would go on spending with nowhere to write; the app can't tell those apart, so it says so next to the button. A routine the engine answers as a chat turn keeps a run row on its message too (origin `routine`, no nonce), and stops like any reply. What the model wrote in the last second and a half isn't kept.
- **Holding a chat in Equipo opens its menu**, as in WhatsApp: «Fijar» / «Dejar de fijar», «Silenciar» (8 horas, 1 semana, Siempre) / «Quitar silencio», «Marcar como no leído» / «Marcar como leído». On the web a right click or a long press with the mouse opens it; screen readers get it as the card's action. Each is the person's own and private (`20261212800000_chat_list_menu.sql`). Up to three pinned chats, after the main agent in the order pinned, with a small pin; a fourth says «Solo puedes fijar 3 chats». General and the main agent are always first, so they offer no «Fijar». Silencing is a push switch with an end (`push_mutes` kind `chat`, `until` null for «Siempre»), honoured where every push is queued (`wants_push`), with a muted bell on the card; Secretaría may propose it through `settings_notifications` (rule 6). «No leído» (`chat_marks.unread`) shows the chat unread until the person opens it; «Marcar como leído» reads it up to now, as opening it does. Pins and the unread mark are the person's arrangement of their list, like snoozing a card: not settings.

Álvaro, 2026-12-12, second round (the details of WhatsApp and Telegram that were missing), all my picks:

- **The phone answers the hand** (`lib/haptics.ts`): a tick the moment a swipe crosses the point where it replies (it used to tap on letting go) and a light tap as the message menu opens. The light tap as a voice note starts and locks was already there; it now has its test.
- **Two taps on a bubble react 👍**, as in Telegram: the same toggle as 👍 in the menu (`useMessageActions`), not on a deleted message or a reply still being written. A link, a photo, a quote or an audio's buttons keep their own taps, and a single tap waits for nothing.
- **«Seleccionar texto»** in the menu of a message with text: its raw words on a page of their own (`SelectText`), to copy any part.
- **The day floats at the top while scrolling** (`FloatingDay`): the day of the topmost message, gone 1.5 s after the scrolling stops, hidden while that day's own pill is at the top; without the fade when the phone asks for less motion. Only the person's scrolls show it (a drag on a phone; a wheel, pointer or finger on the web), never the list's own moves, and it redraws alone, not the list's rows.
- **«Borrador: …» on Equipo's cards**: General's and each agent's, instead of the last line (an agent's news), «Borrador:» in the accent (`useDrafts`, read again whenever Equipo comes back into view). A decision waiting stays: its question is what the card is for.
- **Voice notes play one after another**: when one ends and the very next message is an audio too (a person's note or an agent's audio), it starts (`audioChain`, `NextAudio` in `lib/playback.ts`); the same audio twice never loops. One that has scrolled far off the screen isn't drawn, so the run stops there.
- **An audio picks up where it was left** (Álvaro's own ask): paused, every 2 s while it plays, when the chat is left and when the app goes to the background, its place is kept on the phone by its path (`lib/audioPositions.ts`, the last 50 audios); opened again it shows that place and plays on from it; heard to the end, it is forgotten.

Not checked anywhere but a phone: recording itself (the browser pane blocks the microphone), the system's photo and document pickers, the camera, choosing a profile photo. Left for later: agents reading PDFs and other documents (business-brain.md, PR 2), a mini-player for a note while you leave the chat, «visto por» per person.
