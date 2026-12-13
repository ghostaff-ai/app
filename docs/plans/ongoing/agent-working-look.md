# The agent at work: a live ghost, what it does, words that flow

**Priority:** high — Jaime (2026-12-12): «el escribiendo es una mierda porque lo miro y no me dice nada»
**Gate:** none
**Next:** done once PR 2 lands; then retire this plan

Jaime, 2026-12-12, on how an agent's reply looks while it works: «la animación de ghostaff cuando el agente está pensando o escribiendo me gustaría que fuera mucho mejor», «me gustaría poder abrirlo y que se vean cosas o que por lo menos algo pase». He compared five animated mockups ([the canvas](https://claude.ai/artifact/QSg8HfwqVZ4p6zdW5hZ5fZ): today, A, B, C and A+B+C) and picked **A+B+C**.

Today (`StatusLine` in `components/chat/Message.tsx`): the system's grey spinner and the step in small grey («Pensando…», «Buscando en el correo…»); the text arrives every 400 ms (`flushMs` in `apps/engine/src/chat.ts`) and shows in jumps; at the end «▸ Hecho · 12 s». It says nothing of who is working or what.

## Decisions (Jaime, 2026-12-12)

1. **The ghost is alive** beside the working bubble: it floats with a glow that beats while the agent thinks, leans toward the text while it writes, and smiles when it finishes (the ghost's `happy` picture, as in the decision deck).
2. **What it does, live, and it opens.** The step line has a light running across it and the icon of what it is doing. A tap opens the list of steps: the ones done with a ✓ in grey, the current one beating, and under each what it looked at. Once done, «✓ 3 pasos · 10 s» opens the same list.
3. **The words flow**: the text shows word by word at a reading pace, with a caret beating at its end; when much arrives at once it speeds up so it never falls behind. A reply already finished when the chat opens shows whole, with no animation.
4. **The header says it**: under the agent's name, «mirando tu Gmail…» while it works, as «está escribiendo…» for a person.
5. **Done steps keep their line** with a ✓ in grey, not rewritten in the past tense (sixty lines to rewrite). The detail under a step is **what it looked at** («proveedores/gestoria.md», «“factura gestoría” en tu correo»), not what it found (that would be tool by tool).
6. **Reduced motion**: when the phone asks for less motion, nothing moves; the same information shows still.
7. Everywhere an agent replies (its chat, General), phone and web.

## Approaches

| | What | Trade-off |
|---|---|---|
| **All in the app first, then the engine's steps** (chosen) | PR 1 draws everything from what the engine sends today; PR 2 makes each step say its kind (for the icon) and what it looked at | The list in PR 1 shows the step lines with a generic icon until PR 2 lands |
| Engine first | Structured steps before any look | Jaime waits for the look he asked for behind plumbing he can't see |
| A new native animation library (Skia, masked views) | Richer effects | A new build instead of an over-the-air update; nothing here needs it |

## How it fits

- **No new native module.** React Native's `Animated` (as the rest of the app) for the ghost, the light and the dot; the light on the step line is the same text in the chat's violet seen through a window that slides along it (two transforms on the native driver), so it looks the same on the three platforms. The glow is an SVG gradient (`react-native-svg`, already a dependency). Over the air: the native fingerprint is unchanged (226e2aca…, before and after PR 1).
- **The pieces**, in `components/chat/working/`: `WorkingFace` (the ghost: float, glow, lean, smile), `WorkingSteps` (the line and the list that opens), `useFlowingText` (how much of the text shows now, and whether the caret does). `StatusLine` gives way to them. Every finished reply, old ones too, says «✓ 4 pasos · 9 s» (or «✓ Hecho» for one step), which opens its list.
- **Reduced motion** once, in `lib/motion.ts` (`useReducedMotion`, today copied in `DecisionDeck.tsx` and `TrayDeck.tsx`, which then use it).
- **Live or not** is decided when the bubble first mounts: `state === 'working'` then means live (flows); a message already `done` at mount shows whole.
- **Each new word appears without a fade** (PR 1's call): `Markdown` draws a reply as nested text runs, and a nested run's opacity can't be animated on iOS and Android; the words still come one by one at a reading pace, with the caret. A fade would need the reply drawn word by word outside `Markdown` while it writes.
- **Steps today are strings** (`ChatMessage.steps: string[]`, a jsonb array). PR 2 lets an item be `{ text, kind, detail }` too; the app reads both, so old messages keep working.

## Tasks

**PR 1, the app** (`feat/agent-working-look`): `lib/motion.ts`; `WorkingFace`, `WorkingSteps`, `useFlowingText`; the agent bubble in `Message.tsx` uses them; the header's subtitle in `app/(app)/chat/[agent].tsx` (and General's, if an agent works there) says the current step. Unit tests for what is ours: the step list's states (done, now, the count once finished), the flowing text's pace and catch-up, the header's line, reduced motion showing everything still. By eye on the web and a phone-sized window, light and dark.

PR 1's calls after its review:
- **A paused reply isn't at work.** A chat reply waiting for an AI account to come back (`retry_at`, read now as `ChatMessage.retryAt`) shows its sentence whole beside a clock: no light, no floating ghost, no line in the header. A paused *job* (`runResume.ts`) writes its sentence as the only step without `retry_at`, so the app can't tell it from work yet: it shows whole, with the light; PR 2 marks it.
- **The words shown close what they leave open** (`closeInline`): an unfinished bold, code span or link shows as its words, never as `**` or `[`.
- **The ghost smiles only on «done»**, not when the reply could not finish.

Left from PR 1's review (minor, not done):
- A bubble that remounts while its reply still works (LegendList without `recycleItems`, or opening a chat mid-reply) flows its words again from the first; a count per message id kept outside the bubble would start it where it was.
- Each flowing word lexes and draws the whole reply again (`Markdown`, no `memo` per block): fine for a chat reply, may stutter on a very long one on a slow Android.
- The ghost smiles and «N pasos · 9 s» shows while the last words are still flowing in.
- `GlowingGhost.tsx` hands `accessibilityElementsHidden` to an `Svg`, which React warns about on the web (from before this plan).

**PR 2, the engine's steps** (`feat/agent-steps`):
- **A column of its own, `messages.step_items`** (`{ text, kind, detail? }`), not objects in `steps`: app builds from before draw each item of `steps` as text and would crash on an object. The store writes both from one list (`stepColumns` in `chatStore.ts`): `steps` keeps the words, and goes once no supported build reads it. `packages/shared/src/steps.ts` holds the kinds, the tolerant reader and `stepsOf`, which reads a message from before from its words.
- **The last step is what it does now.** A reply starts on its first step alone; a tool's step goes last when it runs; «Escribiendo» goes last when words come (and again after a tool). So a tool run after a few words shows as current. Builds from before showed the last step too, so they read it the same way.
- **Kinds**: each tool set says its own (memory, mail, money…); a connected account's tool, by the account's area in Conexiones (`stepKindOf`, with Google's non-document apps named), unless the tool says it (Google's and Outlook's calendar and mail). **The detail is read from the call's input** in one place (`stepDetail`: its query, path, address, title or subject, one line, 80 characters at most), not per tool.
- **A paused job's step is of kind «paused»**, like a chat reply's; the app rests on either (`isPausedReply`).
- The list draws each step with its kind's icon and its detail below; the line while it works carries the current step's icon.

After PR 2's review: a detail is clipped by characters (half an emoji is JSON Postgres refuses, which failed the reply); a link's detail is its site only (its path or query may carry a token, and the step is stored before the call is allowed); writing counts once in the list, the last time.

Left from PR 2's review (minor, not done):
- Done steps show their kind's icon, not the grey ✓ decisions 2 and 5 describe: the kind says more; Jaime may prefer the ✓.
- `stepsOf` trusts `step_items` over `steps`: an engine rolled back to before PR 2 would write only `steps`, and a reply would show stale items. Using the items only when their words match `steps` would cover it.
- The mail search's detail rarely shows: `correo_buscar` names its fields `text` and `from`, not in `stepDetail`'s list (`text` is a message's body in other tools, so not added there).
- No test that an account's tool takes its own kind before its area's (`accounts.ts`, `guidedAccounts.ts`).

Its first sketch, kept for the record: a paused job's step says it is paused (the app then draws it as a paused chat reply); each tool declares a `kind` (mail, calendar, memory, web, search, social, docs, files, writing, other) and, where its input says it, a short `detail` (a path, a query, a date range); `updateReply` writes `{ text, kind, detail }` items; `packages/shared` parses both shapes; the app picks the icon by kind. Tests in the engine for the step items, and the shared parser for both shapes.
