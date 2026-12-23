# The way in: from a link or the store to the team at work

**Priority:** medium — every new person goes through it, and every link from a notification or an invitation depends on it
**Gate:** decision:Álvaro for the product changes left (4 and 5)
**Next:** ask Álvaro about proposed changes 4 and 5

Jaime asked (2026-11-19) to improve the flows into the app. Reviewed that night on the web against the local Supabase, reading `app/(auth)/entrar.tsx`, `app/(app)/bienvenida.tsx`, `empezar.tsx`, `crear-empresa.tsx`, `unirme.tsx` and the guards in `app/(app)/_layout.tsx`.

## The way in today

1. **Entrar**: Google (Apple on iPhone), or an email and a six-digit code.
2. **Bienvenida**: your name (required), what you do and how you heard of us (optional).
3. **Empezar**: an invitation waiting for you first, then «Crear una empresa» or «Unirme a una empresa».
4. **Hoy**, with the team of ghosts as vacancies to fill.

Each step is a guard in the layout: no profile sends you to Bienvenida, no organisation to Empezar.

## Found, and what is already done

- **A link opened cold landed on Hoy** (a decision from a notification, Conexiones, an invitation). The profile and organisation providers had one render with a person and nothing loaded, which flipped the guards. Fixed in #23.
- **The code screen** made you tap «Entrar» after six digits, had no resend and looked like it had a real code in the placeholder. Fixed in #19 (its end-to-end check failed on the runner, not the code; rerun on 2026-11-19).
- **Signed out, a link still ended on Hoy after signing in**: the target was not kept across the sign-in. Done (1 below).

## Proposed changes

1. **Done (2026-12-23): where you were going is kept across the sign-in** and the steps after it, and opened once you are past them, on top of the tabs. `lib/openedLink.ts` holds the rules: only the app's own screens, without any code or token in the address; followed once, within an hour, by the person who signs in, never after signing out. In memory on a phone; on the web also in the tab's session storage. A tapped push takes its place. A new screen has to be added there, or named in its test as not followed.
2. **Done (2026-12-23): an invitation link (`/unirme`) shows the invitation** as soon as the person has a name, without Empezar in between. Nothing sends that link yet: «Invitar» only asks the owner to tell the person to sign in.
3. **Bienvenida asks less.** Taken further in [welcome-and-spaces.md](../ongoing/welcome-and-spaces.md) (Jaime, 2026-11-22): the name only, as the first of a few full-screen steps. Only the name is required, and Google and Apple already give it. With a name from the provider, consider skipping the screen and asking the optional questions later, once, on Hoy. Fewer screens before the team is visible.
4. **The first Hoy shows the team working, not a list of vacancies.** «Toca para que empiece» on five ghosts is a lot to choose from cold. Proposal: Secretaría starts on its own when the company is created, and Hoy says what it is doing first («Leyendo cómo es tu empresa…»), with the rest as vacancies below. Needs the engine's first run (build-first-version.md).
5. **Empezar: say what creating a company means**: who will see it (only who you invite), that it costs nothing yet, and that you can create more later.

## Open questions

1. **Answered (Jaime, 2026-11-22): the optional answers go** ([welcome-and-spaces.md](../ongoing/welcome-and-spaces.md)); the name step stays, prefilled. Was: **Skipping Bienvenida** when the provider gave a name: the optional answers (what you do, how you heard of us) feed nothing yet; is losing some of them acceptable?
2. **Decided (Álvaro, 2026-11-21, in the decision deck): creating the company counts as the «yes»;** Secretaría starts reading the moment the company exists. He chose this over the recommendation (she asks with one tap on the first Hoy). **Secretaría starting by itself** on a new company: the product plan's rule is that agents work only when a person says so.
