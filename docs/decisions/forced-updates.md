# Everyone on the latest version, by force

**Summary:** The app starts again by itself on each new version, at a moment with nothing to lose; a native build that no longer gets updates is covered by a page whose only way on is installing the new one.
**Binds:** apps/mobile/lib/appUpdates.ts, apps/mobile/components/UpdateGate.tsx, scripts/release-app-build.mjs, supabase/migrations/20261225600000_app_builds.sql

**Context.** An update over the air reaches only phones with a build of the same native side. On 2026-12-25 Álvaro was still meeting a crash fixed two days before: the version his phone reported was older than the fix, and nothing had told him.

**Decision (Álvaro, 2026-12-25: warn when it is old and force the update, as often as possible while we develop).**

- **Over the air:** looked for on opening and each time the app comes back, a minute apart at most, and applied by starting the app again. When: in the first 10 s if nobody has touched it, or on coming back after 5 minutes away. Never over a voice note or an audio playing, nor when a push or a link brought the person: that would be lost.
- **A native build:** `beta.yml` writes each installable build in `app_builds`; a phone whose own is older gets «Hay una versión nueva» over everything, with «Instalar» (the APK on Android, TestFlight on an iPhone).
- **Fail open:** a check that fails, or a build the table doesn't know (TestFlight may install one before the workflow says it), keeps nobody out.
- **An iPhone's build counts 30 minutes after it was built**, once TestFlight has it.

**Limits.** A build from before this change has no such page: it is installed by hand once. An APK's link lasts 90 days on Expo; if no native change comes by then, run Beta by hand with `force_build`. Production writes no builds yet: before it opens, its link is the store's, and forcing every native build may be too much for customers.
