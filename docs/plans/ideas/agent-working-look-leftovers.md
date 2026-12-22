# Small faults left in how an agent at work looks

**Priority:** low — none was reported by a person; found in the reviews of #256 and #281
**Gate:** none
**Next:** check which still hold in `apps/mobile/components/chat/working/` and fix the ones that show

From the reviews of [agent-working-look](../../decisions/agent-working-look.md):

- A bubble that remounts while its reply still works (opening a chat mid-reply) flows its words again from the first. A count per message id kept outside the bubble would start it where it was.
- Each flowing word lexes and draws the whole reply again (`Markdown`, no `memo` per block): it may stutter on a very long reply on a slow Android.
- The ghost smiles and «N pasos · 9 s» shows while the last words are still flowing in.
- `GlowingGhost.tsx` hands `accessibilityElementsHidden` to an `Svg`, which React warns about on the web.
- `stepsOf` trusts `step_items` over `steps`: an engine rolled back to before #281 would show stale items.
- The mail search's detail rarely shows: `correo_buscar` names its fields `text` and `from`, not in `stepDetail`'s list.
- No test that an account's tool takes its own kind before its area's (`accounts.ts`, `guidedAccounts.ts`).
- For Jaime: done steps show their kind's icon, not the grey ✓ of decisions 2 and 5.
