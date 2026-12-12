# Settings rows and errors that work for keyboards and screen readers on the web

**Priority:** low — found reviewing #270 (2026-12-12); the patterns predate it and are app-wide, so each is a change of its own
**Gate:** none
**Next:** pick one of the three below, change it across the app in one PR, with jest tests on the roles

The review of «Qué decide solo» (#270, fixed in #272) found three app-wide patterns that fall short of AGENTS.md's accessibility floor and Vercel's Web Interface Guidelines:

1. **Rows that open a screen are not links.** The agent's screen (`agente/[id]/ajustes.tsx`) and others open their screens with `router.push` in `onPress`, not `href`. On the web they can't be opened in a new tab and aren't announced as links. Use expo-router's `Link`/`href` (`asChild`) for navigation rows.
2. **Errors aren't announced.** The shared `ErrorText` has no `aria-live` (`accessibilityLiveRegion="polite"` on Android, `role="alert"` or `aria-live` on the web), so a screen reader never hears a refusal.
3. **Choice lists aren't radio groups.** Single-choice rows (autonomy levels, timetable kinds, notification levels) have no `radiogroup` wrapper or `radio` role with checked state.
