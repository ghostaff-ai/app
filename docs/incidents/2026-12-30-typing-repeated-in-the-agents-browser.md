# What a person typed in the agent's browser came out repeated

**When:** reported 2026-12-30 (Jaime, on beta). Since the live view shipped.
**Fix:** `apps/mobile/lib/navegador/typing.ts`.

## What happened

Taking the agent's browser, each key sent again all the ones before it: «hi» reached the page as «hhi». In a Recruitee
form, typing a salary of 90000 left «990900900090000», which is 9, 90, 900, 9000 and 90000 in a row.

The screen has a hidden input that raises the phone's keyboard. It sent the input's whole text on every change and then
emptied it with `clear()`. React Native applies `clear()` only if it carries the input's latest event count, and inside
`onChangeText` it still carries the previous one, so the input was never emptied. Backspace had the same fault: it
deleted a character and typed the rest again.

## Why nothing caught it

The screen's test checked that `clear()` was called, on a mock, and typed a single text. No test typed letter by letter,
and the pass on a real phone, fast typing included, was still open in the plan.

## The fix

The input keeps its text and the page gets only what changed: Backspaces for what went, then what was added. Closing the
keyboard replaces the input by an empty one.

What stops it coming back: `apps/mobile/__tests__/handoffTyping.test.ts` and the letter by letter test in
`navegador.test.tsx` feed the input as React Native does, its text growing, and check what goes on the wire.
