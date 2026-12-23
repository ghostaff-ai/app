# Settings rows that work for keyboards and screen readers on the web

**Priority:** low — found reviewing #270 (2026-12-12); the patterns predate it and are app-wide, so each is a change of its own
**Gate:** none
**Next:** change it across the app in one PR, with jest tests on the roles

The review of «Qué decide solo» (#270, fixed in #272) found app-wide patterns that fall short of AGENTS.md's accessibility floor and Vercel's Web Interface Guidelines. Errors are now said aloud (`Announced` and `ErrorText`, components/ui.tsx) and rows that only open a screen are links (`ListRow` with `href`, `PressableLink`). This is left:

**Choice lists aren't radio groups.** Single-choice rows (autonomy levels, timetable kinds, notification levels) have no `radiogroup` wrapper or `radio` role with checked state.
