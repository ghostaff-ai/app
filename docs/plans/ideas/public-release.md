# Opening Ghostaff to the public: what the stores ask that the app doesn't have

**Priority:** high — a review refuses the app without these, and none was in a plan
**Gate:** decision:the founders — how each of the first four looks and reads in the app
**Next:** on a yes, build 1 to 4 on beta; 5 to 7 once production is up ([environments.md](../ongoing/environments.md))

Production coming up empty needs none of this. Checked in the code on 2026-12-24.

## In the app, and people see it

1. **Permission before the AI gets personal data.** Apple's [guideline 5.1.2(i)](https://developer.apple.com/app-store/review/guidelines/) asks for a clear notice and an explicit yes before personal data goes to a third party's AI. Today the page that connects an AI says where data goes (`AiConnectionPage.tsx`), and a person who joins by invitation never sees it.
2. **Reporting an answer.** Google Play's [AI-generated content policy](https://support.google.com/googleplay/android-developer/answer/14094294) asks for a way to report an offensive answer without leaving the app. A message can be copied, edited or deleted, not reported (`useMessageActions.tsx`).
3. **Privacy policy and terms**, linked at sign-in and in «Tu cuenta». No screen links either.
4. **The camera's and the photos' permission texts** name only the guides (`app.config.ts`); the chat and the profile photo use them too. It changes the native side: a new build.

## Behind it

5. **A way in for the reviewers.** Both stores ask for an account with something in it, and sign-in is a code sent by mail. They also need an organisation with an AI connected, or every agent is mute.
6. **The store builds.** `eas.json` has the `production` profile but no `submit` for it, and no workflow builds or updates the app from `main` (`beta.yml` is beta's). It needs the App Store Connect and Play records first.
7. **ghostaff.ai/app moves to production.** The web build uses beta's key and engine (`web`'s `deploy.yml`; `APP_RETURN_ORIGINS` and `LEADS_ORG` in `scripts/env.sh`).

Later, before each is offered to anyone: a consent screen for health data, which is a special category.
