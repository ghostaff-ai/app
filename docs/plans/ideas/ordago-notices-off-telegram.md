# Órdago's automatic notices leave Telegram

**Priority:** high — they are the last thing that keeps Órdago's Telegram group alive
**Gate:** decision:Álvaro's `go` on the table below (direction given 2026-12-14)
**Next:** on `go`, move to ready/ and build the Releaser's two avisos and the failure notice first

**Goal:** nobody at Órdago needs the Telegram group: each notice is dropped, becomes part of an agent's own work, or reaches a person from Ghostaff.

**Context.** The agents left Telegram on 2026-12-12 and the founders' conversation was imported on 2026-12-14. What is left is what Órdago's systems post: 46 notices from 2026-11-28 to 2026-12-13, all through one road (the `notify` topic of `ordago-prod`, read by the home server's `notify-gateway`, `ordago-apps/docs/ops/telegram-alerts.md`).

Álvaro, 2026-12-14: first ask which notices should exist at all. Most are an agent's work, not an alert. Crashes and serious failures stay alerts. Spending is something Finanzas reports when it sees fit. From the Releaser he wants to be told when a release reaches beta and when it reaches production. The format is ours to choose.

## What happens to each

| Notice (count) | Becomes |
|---|---|
| Preview of tomorrow's reel or story (8) | Dropped: Orgánico's tray «Piezas» has the piece, with its OK and its veto |
| Story to upload by hand (10) | Orgánico's work: a tray item with the image and the sticker's text, no push of its own |
| Crash spikes, outages, dead-lettered work (2) | The one real alert: a message in Desarrollo's chat that pushes |
| Release reaches beta or production, or its deploy fails (4, with web deploys) | The Releaser's avisos, which push; a web deploy is dropped |
| Google spending (6) | A line in Finanzas's Monday report when it is out of the ordinary |
| First tournament of a club, tournaments cancelled (13) | Comercial reads them and says what matters in its report |
| Weekly and monthly numbers (3) | Dropped: Dirección's Monday review gives them |

**Why a story is uploaded by hand.** Instagram's API takes no poll or quiz sticker, so a person uploads those from the phone, at their time (`a_mano` in `ordago-reels/publicacion/publicador/main.py`; Jaime, 2026-11-04). The notice is what makes it happen: with neither it nor the tray item, the story never goes out.

## What has to be built

1. **In Ghostaff, one thing: an outside event that posts to an agent's chat** and pushes, with a key of the organisation's that can do only that. It is the «outside event» that [agent-pings.md](../ongoing/agent-pings.md) left for later. No model runs. If Ghostaff is down the sender keeps it and retries.
2. **The Releaser's avisos** «Versión en beta» and «Versión en producción», made from the card as any aviso. Check first whether the legacy runner can fire one; if not, they wait for [agents-run-ci.md](../ready/agents-run-ci.md).
3. **In Órdago's business repo:** Orgánico's tray item for a story by hand, Finanzas's and Comercial's lines, and the read access each one lacks.
4. **The old road:** a week with both, compared notice by notice; then `ordago`'s channels go from `notify-channels.yml` and the group is archived.

Outside this plan: the Homelab, Cultuvilla and Professional groups.
