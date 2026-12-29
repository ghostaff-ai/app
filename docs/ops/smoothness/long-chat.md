# Long chat: open it, write, watch a reply, scroll back

Last pass: 2026-12-23. General and Dirección's chat with 830 messages each (markdown with tables, a photo in ten, a
voice note in five), the 300 newest loaded. **Measured on the web build** (`expo export`, minified, in Chrome at 390 × 844
against the local Supabase), counting in React's commits how many messages drew again. There is no Android emulator
on the Mac it ran on, so late frames on a phone aren't measured there. Since 2026-12-29 `pnpm smooth:measure` has
the flow `long-chat` (`.agents/smooth/long-chat.json`): it opens Dirección's chat of 700 messages in the busy company
and scrolls up twice, on the fast phone, the slow one and the slow network, with the requests each step made.

## On the emulator (2026-12-29)

The flow `long-chat`, five plays at each speed on `develop` at #528, the busy company, load per core 0.03 to 0.17.
**A measurement only: nothing was changed.** No step showed a spinner: the chat opens from what the phone kept.

| Step | Late frames | Frozen | JavaScript | Memory | Views | Requests | Network |
|---|---|---|---|---|---|---|---|
| Open Dirección's chat | 1 | none | 0.49 s | 195 MB | 790 | 34 | 700 KB |
| Scroll up, four swipes | 0 | none | 0.58 s | 237 MB | 801 | 1 | 2 KB |
| Scroll up, eight more | 0 | none | 1.11 s | 257 MB | 807 | 1 | 2 KB |
| The same on the slow phone | 3, 1 and 2 | 0.09, 0.02 and 0.04 s | 0.48, 0.58 and 1.06 s | the same | the same | 34, 3 and 1 | 700, 195 and 2 KB |
| The same on the slow network | 1, 0 and 0 | none | 0.72, 0.55 and 1.08 s | the same | the same | 34, 1 and 1 | 535, 2 and 2 KB |

The first play of the sitting is the only one that downloads the photos, which the app then keeps: its two scrolls
made 7 and 13 requests and brought 5.9 and 11.7 MB, some 40 photos at 442 kB each. Every later play found them on
the phone, until the links to them were some 50 minutes old ([tabs.md](tabs.md), «What to fix first»).

Scrolling up drops no frame on the computer's speed and at most three on the slow phone. What it costs is
JavaScript, about 0.14 s a swipe, as each message is made from nothing when it comes on screen: the same as the web
count below. Memory grows 62 MB over twelve swipes and stays far from Android's ceiling.

**What to fix first:** nothing here makes a person wait. If one thing: the photos arrive whole, 442 kB each, and
are drawn smaller than that; a smaller version for the chat would cut the first scroll's 17 MB. Not looked into:
whether the storage can serve one, or it has to be made when the photo is sent.

## On the web (2026-12-23 and 24)

Some 19 messages are mounted at a time. How many message draws each step cost, in General:

| Step | Before | After | JavaScript before → after |
|---|---|---|---|
| Write 40 letters | 19 | 0 | 84–93 → 52–66 ms |
| The box grows six lines | 57 | 0 | 68–79 → 19–24 ms |
| Someone else types for 9 s | 114 | 0 | 100–156 → 29–32 ms |
| A reply arrives in 30 pieces | 343–600 | 14–23, all the reply's own | not comparable: it depends on how busy the computer was |
| Five reactions arrive | 120 | 5 | 121–128 → 29 ms |
| Scroll 18 000 px up | 94 | 94 (each is new) | the same |

Reading the chat again when nothing changed (2026-12-24, counted in the tests, timed in Node): it happens as the chat goes
live and six times after each message sent.

| Step | Before | After |
|---|---|---|
| Messages drawn again | all on screen, 19–20 | 0 |
| Messages asked for, opening it | 900 (three reads of 300) | 380 |
| Messages asked for, after one is sent | 1 800 | 240 |
| Putting the first 300 in the list | 12 ms | 0.1 ms |

And what scrolling downloads, with a photo in ten messages (442 kB each):

| Step | Before | After |
|---|---|---|
| Scroll 18 000 px up: photos not seen yet | 8 links asked, 8 photos, 3.5 MB | the same |
| Back down, past the same photos | 8 links asked, 8 photos, 3.5 MB | nothing |

## What was wrong

Each chat's screen gave the list a new `extraData` on every render, and the list draws every mounted row again when
that changes. Keeping the array wasn't enough: the handlers of each message, its reactions and the cards' controls
were new objects too, some of them with every word of a reply.

A photo asked for a new signed link each time it came on screen, and a new link is a new address: nothing that keeps
pictures could tell it was the same photo.

## What was done

- `MessageView` is memoised, and the screens hand it things that stay the same while they mean the same. The list
  has no `extraData` of its own to keep in step: it goes by `renderMessage`, a `useCallback` whose list says it all.
- Each message keeps its handlers and its list of reactions (`useMessageActions`).
- The cards' controls go only to messages with such a card (`cardControls`).
- Every picture's link is kept 50 of its 60 minutes and shared by all who draw it (`lib/links.ts`): the chat's photos,
  quotes, Archivos, covers and faces. It is also there after reopening the app: the newest hundred stay on the phone,
  no longer than those 50 minutes. It is forgotten on signing out, and asked again if it doesn't open.
- A message read again that says the same stays the very object it was (`merge` in `useChat.ts`), and only the first
  read and those after a dropped connection ask for the whole page: the rest ask for the newest 40, and for the page
  when the oldest of those isn't on screen (`__tests__/useThreadCatchUp.test.tsx`).
- `__tests__/chatRedraws.test.tsx` mounts both screens and fails if any of that breaks.

## What still costs most

Scrolling back: a message is made from nothing each time it enters the screen, 2 to 3 ms each on a computer.

## To decide

Nothing.
