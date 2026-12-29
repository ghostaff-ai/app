# A floating bar, the space's logo on every screen, and Empresa in sections

**Priority:** high — the founders' daily screens (Álvaro, 2026-12-17)
**Gate:** none
**Next:** seen on the beta app, on an iPhone and an Android phone; then take `modules/tab-hold` out with the next native change

Álvaro, 2026-12-17: no names in the navigation bar, «a more minimalistic floating bar» like Instagram's; the company's logo in the top right corner of every main screen, to change between companies; in Empresa, a chart first of how the spending is shared out, then its sections one at a time. The drawing he approved: [the mockup](https://claude.ai/artifact/QPy6PwQnYMparkuhWb4Dk5).

## Decisions (Álvaro, 2026-12-17)

1. **The tab bar is our own** (`components/TabBar.tsx`), the same on iPhone, Android and a narrow web window: a floating pill with three icons, their names only for a screen reader, and an orange dot on Decisiones when something waits. It reverses app-design.md decision 25 for the bar: the iPhone loses Apple's Liquid Glass one. It shows on the three main screens; a page opened from Empresa has the way back in its header, and a decision in focus has its «×».
2. **Where the AI goes is one ring with two views**, Agentes and Cuentas, subscriptions and keys together. Every use is valued at the API's list price (`spendUse`, over `ai_usage_by_model`), and only percentages are shown for it: a subscription isn't paid per use, so a total in dollars would be false. An account says under its name its week used (a subscription) or its cost in the period shown (a key). A tap on its dot takes a part out and the rest is shared out again. Uses of a model with no known price are counted and said, not hidden.
3. **The space's logo, at the top right of every main screen, opens one menu** (`components/SpacesMenu.tsx`): your spaces, creating or joining one, and «Tu cuenta». «Cerrar sesión» isn't in it, where it was noise: it is the last row of «Tu cuenta», under your name, email, photo, notifications and channels. A hold on the space's tab opens the same menu. On a desktop only Empresa has the logo, beside the sidebar's own switcher.
4. **Empresa's sections, one at a time: Cerebro, IA, Herramientas, Personas** (Álvaro, 2026-12-17, later the same day; it replaces the first order, Herramientas · IA · Claves · Personas · Datos). Cerebro comes first and opens with the page: the memory, Registro, Archivos, Con quién trabajáis, Nombre y logo. Claves is no longer a section: to a person a key and a connected account are both something the agents work with, so **Herramientas lists both**. Each account is its own row, by the account itself (its email) with its service under it («Gmail», «iCloud», «Google») and that service's logo, and opens its own page: two mailboxes are two rows, each opening that mailbox (`conexiones/correo?id=`), not one shared list. A key whose maker we know («Pagos», a Stripe key) goes among the tools by that maker, with «Clave» under it; the rest are «Otras claves» under the list. One «Añadir herramienta» covers both: its catalogue already offers «Una clave o contraseña». A section with something failing carries a dot, since it may not be the one on view; for Herramientas that includes a key an agent needs and nobody stored, or one that stopped working.
5. **A part of the ring opens into what is inside it, as a list opens a sub-list** (Álvaro, 2026-12-17; `lib/spend.ts`). One tap on a part, on the ring or on its row: it goes on top with its colour, name and percentage, the others go, and under it comes what it holds, in shades of its colour. One more tap on it, or on the middle of the ring, closes it. An agent opens into the accounts it uses, an account into the agents that use it, and each of those into its models; «Otros» opens into the parts it gathered. Because a row now opens, taking a part out is a tap on its dot (decision 2 had it on the name).
6. **The ring stays put, and a button picks the period** (Álvaro, 2026-12-18). The ring sits at the top left of the card at one size, whatever the rows beside it, the state or the period, so opening a part or switching views never moves or resizes it. The caption under it («Reparto del gasto en diciembre») is gone: a button at the top right says the period («Diciembre») and opens a menu of every month with any use, the latest first, and «Todo», all of them added up. It starts on this month. The note of uses with no known price stays, under the card, only when there are some.
7. **Under each AI account in IA, how far it is** (Álvaro, 2026-12-18). A subscription shows its week as a thin bar, in the colours of its own page (amber from 80 %, red when it runs out), with «62 % de la semana · Se renueva …»; a key, which has no week to fill, says what it cost this month. The 5-hour window stays on the account's own page.

It replaces empresa-equipo-decision.md decisions 1, 2 and 5, and hold-space-tab.md, the plan of the native hold, retired here (two files of the native module still name it; they go with it).

## Known limits

- There is no blur behind the bar: it needs a native library, so a new build. The bar is opaque instead.
- `modules/tab-hold` and its keep rule in `app.config.ts` are unused. Removing them changes the fingerprint, which would keep this change from going over the air, so they leave with the next native change.

## Tasks

- [x] The bar, the menu, the ring, the sections; `ai_usage_by_model`
- [x] A part opens into what is inside (decision 5)
- [x] The ring stays put; a period button instead of the caption (decision 6)
- [x] Each AI account in IA shows its week as a bar (a subscription) or its month's cost (a key) (decision 7)
- [ ] Seen on an iPhone and an Android phone in the beta app (in the iPhone simulator on 2026-12-29, iOS 26.2: the bar on Equipo, Plan and Empresa, and Empresa's first section, all as designed)
- [ ] Remove `modules/tab-hold` and its keep rule, with the next native change
