# A decision understood at a glance, with its video on the card

**Priority:** high — Álvaro couldn't understand a decision of the Releaser's, and left the app to watch Orgánico's videos (2026-12-12)
**Gate:** blocked:a new beta build (two native modules), then a founder watches a piece and a reel on their phone
**Next:** Álvaro plays one of Orgánico's pieces and an Instagram reel on the new beta build; then retire this plan to docs/decisions/

## Decisions (Álvaro, 2026-12-12)

1. **No code in a decision, ever, and hard word limits.** He compared six ways of writing the same two decisions ([the experiment](https://claude.ai/artifact/UsrfoPcDJ5RoYyuEHgvrEY)) and picked C: question 12 words, context 40 (20 since 2026-12-30, [decision-card-colours.md](decision-card-colours.md)), an option 3, what each answer does 15. One guide for every agent, in its runs and in `pedir_decision` (`packages/shared/src/record/decisionGuide.ts`).
2. *(Since 2026-12-30 the first picture or drawing shows too: [decision-card-colours.md](decision-card-colours.md), decision 3.)* **Only that shows when it opens.** The rest waits under «Saber más», for who scrolls: the explanation (`detalle`), the drawings, the quote and its sources, «Cómo surgió». A context past its limit (an older decision) is under it too (`decisionFace.ts`).
3. **What has to be seen is on the card**: videos, pictures, carousels and Instagram posts, in any agent's decisions and trays (`medios`), on the phone and the web. Never a link to a panel. A video starts when tapped, with sound.
4. **Nothing is stored for it.** The organisation's files stay in its own bucket, opened by a link that ends in an hour, signed as its Google Cloud account for a person who sees the card (`apps/engine/src/cardMedia.ts`). An Instagram post plays in Instagram's own player.
5. **A note is spoken** (Álvaro, 2026-12-12): on a tray's item the mic sits between the answers, on a decision beside «Más tarde» (since 2026-12-30), and works as the chat's: hold to record, slide up to lock, slide left to cancel; a tap opens the box to type. What was said comes back as text into the box, seen before answering, and goes with the answer as any note (`apps/mobile/components/card/CardMic.tsx`, the engine's `dictation.ts`). The audio is not kept.
6. *(Replaced 2026-12-30 by [decision-card-colours.md](decision-card-colours.md), decisions 3–5; still no «Te recomiendo».)* **The agent at the left, the question at the right** (Álvaro, 2026-12-14): the ghost is smaller, with only its name under it. No «te pregunta · 2 de 2», and no «Te recomiendo»: the pick is the bright button. A yes-or-no still says what its «Sí» means, in «Con el sí». «Saber más» floats under the buttons.

## How it holds

- **The agent hears of a bad decision.** `pedir_decision` refuses one over the limits or with code. One written as a file shows anyway, and the agent's next run is told what to fix (`decision_problems`, `unreadFiles.ts`), also when the file can't be read at all: one of SEO's went unseen from 7 to 12 December for a colon in its question. A limit has a quarter of grace. Code is spotted by its marks (backticks, addresses), so a bare branch name gets past the check; the guide is what stops it.
- **A finger on a video never answers the card** (`apps/mobile/lib/mediaTouch.ts`).
- **On the web a video uses the browser's player**, not expo-video's, which silences a file from another host without CORS headers. expo-video's config plugin stays out: its options would drop the background audio voice notes use.

## Open

- Instagram's player can change or ask to sign in: then the card shows what Instagram shows, and its links open outside the app. A private or deleted post can't play.
- Instagram doesn't tell its player's height to a frame, so it is worked out from the width (`instagramHeight.ts`).
