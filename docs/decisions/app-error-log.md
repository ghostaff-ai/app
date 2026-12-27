# The app's errors go to our own engine's log

**Summary:** Every error of the app goes to our own engine, which writes it to Cloud Logging (`engine.app.error.reported`); no Sentry, no Crashlytics.
**Binds:** apps/mobile/lib/errorLog.ts, apps/mobile/lib/hooks/useErrorLog.ts, apps/engine/src/appErrors.ts, packages/shared/src/appErrors.ts

**Context.** On 2026-12-25 a tapped push landed in an error on Álvaro's phone. The crash screen had counted it, but softer errors («No encontramos este agente») left no trace. He asked for every error to be recorded, and whether that needs Sentry.

**Decision (Álvaro, 2026-12-25: record all of them; the means, the agent's).** The app sends them to `POST /app-errors`, signed in, and the engine logs one `engine.app.error.reported` line each, beside its own. Read them:

    gcloud logging read 'jsonPayload.message="engine.app.error.reported"' --project ghostaff-beta --freshness 7d

- **Warnings, never errors**, so a phone's trouble doesn't set off the engine's alerts.
- **Never what anyone wrote**: the error's own words, with secrets and emails blanked on the phone and again on the engine, the path, the build and the update.
- **Kept on the phone until sent**: a crash is told at the next launch, one before sign-in once someone signs in. The same one again only counts up.
- Nothing is sent from a development build.

**Rejected.** Sentry: another company holding data, a cost, a native module (so a new build to install). Firebase Crashlytics: we have Firebase only to deliver Android's pushes; it needs the native module too and stores its data in the United States (invariant 2).

**Limits, and when to look again.** A crash in native code never reaches JavaScript, so this can't see it; and a release's stack names no source files. If either costs real time, reconsider a crash reporter.
