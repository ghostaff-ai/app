# An answered decision card stayed stuck, and its answer was not saved

**When:** reported 2026-12-31 (Jaime, on beta). Since the cards by colour (#542), 2026-12-30.
**Fix:** `apps/mobile/lib/keyboard.native.tsx` and its web twin `keyboard.tsx`.

## What happened

Tapping an answer folded the card into its smiling ghost and stayed there: no next card, and the answer never reached
the database, since the deck hands it on when that animation ends.

`KeyboardFloat` tells the card how much room its page has (`onRoom`) from an effect that depended on the callback. #542
passed it a function made on each render, which kept the room in state: each report drew the card again, which made a new
function, which reported again, without end. On an iPhone the app's thread stayed at 100 % and the end of the animation
never got its turn.

## Why nothing caught it

- The deck's and the card's tests put a stand-in for `KeyboardFloat`, and its own tests passed no `onRoom`.
- On the web the loop runs too, but the browser still gets to the animation's end, so the card moved on.
- CI's Android emulator has its animations off, so an answer there skips the fold.
- It landed without being seen on a phone or a simulator.

## The fix

`KeyboardFloat` reports the room when what it measured changes, whatever function it is given. On an iPhone simulator
(release build) the same tap left the old version stuck at 100 % of a CPU, and the fixed one, at 1 %, went through the
whole queue: a button, a swipe, «Más tarde», a pull down, and words typed with the keyboard up.

What stops it coming back: `apps/mobile/__tests__/FocusCardRoom.test.tsx` draws the card with the phone's real
`KeyboardFloat`, measures it and checks it settles.
