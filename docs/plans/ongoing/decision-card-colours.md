# A decision card with a colour for what it asks

**Priority:** high — Jaime found the card overwhelming: all text, all black (2026-12-30)
**Gate:** blocked:the next app update on the founders' phones, then a few days of the agents writing `pide`
**Next:** Jaime and Álvaro try it on their phones, by day and after dark; then retire this plan to docs/decisions/

Jaime, 2026-12-30: «me abruma todo texto sin contexto y todo negro el fondo, lo de más tarde lo veo pequeño, quizás hay que darle un estilo por decisión o emoji». Of three drawn styles ([the canvas](https://claude.ai/artifact/AiJWmVE6HAQwGzZYypFSKu)) he picked **A, «Color por tipo»**.

## Decisions (Jaime, 2026-12-30)

1. **The whole card wears a colour, and a pill with an icon and words says what is asked**: «Elegir rumbo» (blue), «Dar el visto bueno» (pink), «Dinero» (teal), «Te toca a ti» (violet), «Firmar una regla» (sky) and «Con cuidado» (ink). The words always go with the colour, so nobody has to learn or tell apart a colour.
2. **It follows the phone's light and dark.** The always-dark ground is gone from decisions.
3. **One short sentence, then something to look at.** Under the question, one line of context; under it, on a card of its own, the first thing the agent attached or drew. With nothing to show, the card does without.
4. **The answers are the buttons**, each with what it does written on it, the agent's pick filled in. No «Otra» sheet.
5. **«Más tarde» is a big button by the thumb**, says «Mañana a las 8:00», and has the mic beside it.

6. **A tray's item looks the same as a decision** (founder, 2027-01-01; it replaces «the trays stay dark»). It wears the approval's pink, light or dark with the phone, with the tray's name in the pill, the same face and the same full-width answers. What stays different is what it is: a tray is a run of similar items with the tray's own two or three answers, and has no «Más tarde».

It replaces, in [empresa-equipo-decision.md](empresa-equipo-decision.md), decision 6's dark ground and round floating buttons and decision 9; and in [card-media.md](card-media.md), the 40 words of context (1), what shows at first (2) and the layout (5's place for the mic, 6). The gestures, «Deshacer» and the hidden pick of a high-stakes card stay.

## How it is built (my picks)

- **The agent says it in `pide`** (`rumbo`, `visto-bueno`, `dinero`), a closed list, documented in Órdago's `por-decidir/README.md`; `decisions.asks_for` in the database. The other three looks come from what the card already says: a rule, `importancia: alta`, `pendiente`. Without `pide`, options read as «Elegir rumbo» and a yes-or-no as «Dar el visto bueno», so older decisions and older apps keep working (`components/decision/look.ts`).
- **High stakes wins over money**: «Con cuidado» changes how you answer, so it has to be seen.
- **Context is 20 words for what an agent writes now**; an older decision still shows up to 40, and its agent isn't told it is too long (`decisionFace.ts`, `sync.ts`).
- **The colours are computed from the palette**, not written by hand (`cardPalette` in `lib/palette.ts`), and `contrast.test.ts` checks every word and icon on every look, by day and after dark.
- **The answers fold to their names** while you read below the face or write, so they never cover the page. On a small phone, or with large text, they are folded from the start and what each does is under «Saber más», as it is on a card already answered.
- **One face, drawn once**: `CardFace` and `FocusHeader` (`components/decision/CardFace.tsx`) draw both a decision and a tray's item, so they can't drift apart.

## Progress

- [x] The field, the guide the agents read, the card in the app, on the web too
- [x] The trays' items in the same look (2027-01-01)
- [ ] Seen on a phone
