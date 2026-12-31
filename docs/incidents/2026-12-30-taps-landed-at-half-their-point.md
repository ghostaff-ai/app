# Taps in the agent's browser landed at half their coordinates

**When:** 2026-12-30, on beta for some hours, from the sharp frames (#536). Found by a test, before anyone reported it.
**Fix:** `exclusive` in `apps/runner/src/streamer.ts`.

## What happened

With the page repainting, about 1 tap in 4 landed somewhere else: one at x = 300 reached the page at 150.

The frames sent are screenshots of a tab scaled to 2 pixels per CSS pixel. While Chromium takes one it changes the tab's
emulation, and then puts back the one there was. A touch played in between is read at the other scale. A new size set in
between is undone.

## Why nothing caught it

The live test tapped on a still page, where no screenshot is being taken. The measure of the screenshots looked at their
size and time, not at what else was going on in the tab.

## The fix

Screenshots, touches and changes of size go one at a time. A screenshot takes 30 to 70 ms, so that is the most a touch
waits.

What stops it coming back: `streamer.live.test.ts` taps 60 times on a page that never stops repainting, and
`streamer.test.ts` holds a screenshot and checks that no touch is played.
