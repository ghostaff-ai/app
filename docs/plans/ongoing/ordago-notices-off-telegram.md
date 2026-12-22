# Órdago's automatic notices leave Telegram

**Priority:** medium: the switch is made; what is left is seeing each notice work for real
**Gate:** none
**Next:** go down «Left to see» below, tick what has happened and fix what has not; with all of it ticked, retire this plan

**Goal:** nobody at Órdago needs the Telegram group: each notice is dropped, becomes part of an agent's own work, or reaches a person from Ghostaff.

**Context.** The agents left Telegram on 2026-12-12 and the founders' conversation was imported on 2026-12-14. What is left is what Órdago's systems post: 46 notices from 2026-11-28 to 2026-12-13, all through one road (the `notify` topic of `ordago-prod`, read by the home server's `notify-gateway`, `ordago-apps/docs/ops/telegram-alerts.md`).

Álvaro, 2026-12-14: first ask which notices should exist at all. Most are an agent's work, not an alert. Crashes and serious failures stay alerts. Spending is something Finanzas reports when it sees fit. From the Releaser he wants to be told when a release reaches beta and when it reaches production. The format is ours to choose.

Approved by Álvaro on 2026-12-14 («go»), the table as it stands.

## What happens to each

| Notice (count) | Becomes |
|---|---|
| Preview of tomorrow's reel or story (8) | Dropped: Orgánico's tray «Piezas» has the piece, with its OK and its veto |
| Story to upload by hand (10) | Gone: since 2026-12-14 no story carries a sticker, all publish themselves (Jaime, 2026-12-10). The open-match ones («Faltan N para echar un mus») still go to Telegram; they will publish themselves too, with «Enlace en la bio» (Álvaro, 2026-12-16) |
| Crash spikes, outages, dead-lettered work (2) | The one real alert: a message in Desarrollo's chat that pushes |
| Release reaches beta or production, or its deploy fails (4, with web deploys) | The Releaser's avisos, which push; a web deploy is dropped |
| Google spending (6) | A line in Finanzas's Monday report when it is out of the ordinary |
| First tournament of a club, tournaments cancelled (13) | Comercial reads them and says what matters in its report |
| Weekly and monthly numbers (3) | Dropped: Dirección's Monday review gives them |

**A player's report («Denuncia», `report:*`, severity `warn`) puts an agent to work, instead of only notifying** (Álvaro, 2026-12-15). A new agent, «Comunidad», in Producto's department (Jaime answers for it), looks at the report, recommends hiding it, leaving it or warning the author, and asks a person to decide; it never hides anything itself. Every report needs an answer soon: Apple asks for action within 24 hours (`moderationAlert.ts` in ordago-apps). The app hides a post by itself at 3 reports. The founders' email for each report stays. Until this is live, reports reach only Telegram and that email.

## What has to be built

1. [x] **In Ghostaff, one thing: an outside event fires an agent's aviso**, the «outside event» that [agent-pings.md](agent-pings.md) left for later. No model runs.
   - **The key:** the owner's keys of `answer_keys` take one more scope, `aviso:<agent id>/<aviso key>`, checked by `create_answer_key` against `agent_avisos`. The same screen lists, makes and revokes them («Claves de lectura» gets a wider name: a key may now also fire an aviso). A key fires only what its scope names.
   - **The call:** `POST /avisos` with the key: `agent`, `aviso`, `text`, an optional link and the sender's own id for the event. The same id twice posts once. A recovery («ya no falla») posts without a push.
   - **The message** lands in the agent's chat and says which system sent it, so nobody takes it for the agent's words. The push says only the aviso's label, as every aviso.
   - If Ghostaff is down the sender keeps it and retries.
   - **Built 2026-12-14** (`apps/engine/src/outsideAvisos.ts`, `20261214400000_outside_avisos.sql`; the contract is in [architecture.md](../../architecture.md)).
   - **Live 2026-12-14:** Desarrollo's aviso «Fallo grave» on the beta; Álvaro's key «Monitorización de Órdago», allowed only that aviso, in homelab's sops store (`notify_ghostaff_keys.ordago`, homelab #460); `notify-gateway` fires it for each critical alert of channel `ordago` except `budget:*`, and each recovery without a push (homelab #459), deployed the same day. A quiet test message («prueba-conexion-2026-12-14») reached Desarrollo's chat.
2. [x] **The Releaser's avisos** «Versión en beta» and «Versión en producción» (2026-12-14). The legacy runner can fire them: the database takes `<aviso>` out of any agent message. Their rows are on the beta, and its README (`ordago-app/business` 3b36ea9) says when to use each, and `te_necesita` for a release that stops. Left: see the first one arrive.
3. [x] **Finanzas, Comercial and the last stories.**
   - [x] Finanzas compares last week's Google spending with the four before, on Mondays, and says it only when out of the ordinary (`agentes/finanzas/scripts/gasto_google.py` in `ordago-app/business`). The organisation's Google account reads `ordago-prod.billing_export` since 2026-12-16 (Álvaro's yes). Left: see it run as the agent.
   - [x] The open-match stories publish themselves on Instagram, with «Enlace en la bio» (`ordago-reels` bb73ba7, deployed 2026-12-16). Its first run, at 19:00 that day, read the matches without errors and none was due. Left: see the first story come out.
   - [x] Comercial: clubs' first tournaments and cancelled ones, from a read-only view without players (2026-12-16: `agentes.torneos_recientes`, ordago-apps #2196, live in production; `marketing/scripts/comercial-torneos.py` in `ordago-app/business`). Left: see it run as the agent.
4. [x] **Player reports put «Comunidad» to work** (live 2026-12-16).
   - **The road:** Órdago's report notice → `notify-gateway` (`ghostaff_event` on channel `ordago`, `only_keys: ["report:"]`, homelab #463 and #464) → `POST /events` (#297) → a run. Telegram and the founders' email still carry each report too.
   - **The agent** answers to Jaime and has only Read, Glob and Grep over its own folder, since it reads strangers' words: no Bash (it would bring internet and the organisation's Google account), no writing, so it opens no decision card and asks in its chat with `te_necesita`. It recommends keep, hide or delete, which is what the console has. It starts from what the notice carries; the author's history needs read access it does not have.
   - **Its key** is Álvaro's «Denuncias de Órdago», scope «Comunidad», stored as `notify_ghostaff_keys.ordago-denuncias` in homelab.
   - **Tried end to end 2026-12-16** with a made-up report sent as `homelab` (`report:prueba-2026-12-16-a`), so Órdago's own function was not in the path: taken at 14:51, run started at 14:55, answer in its chat at 14:58. Left: see the first real one arrive, and that it pushes (`te_necesita`).
5. [x] **The old road is closed** (2026-12-16, without the week side by side: Álvaro, the same day).
   - Homelab's channel `ordago` is now these agents and no Telegram chat (homelab #466 and #467, deployed). Medium alerts, which only Telegram carried, reach Desarrollo like the serious ones, so its aviso is called «Fallo en Órdago» (key still `fallo-grave`). If Ghostaff takes nothing for 15 minutes, the Homelab group is told once.
   - **A reel that did not publish goes to Orgánico, not Desarrollo** (Álvaro, 2026-12-19). The publisher's alert «Reels: fallo al publicar» (`ordago-apps` `infra/monitoring/policies/reels-publish-failed.yaml`) fell into Desarrollo's catch-all route with the medium alerts. A route before Desarrollo's now wakes Orgánico, who runs the reels' calendar, with a key allowed only that (`notify_ghostaff_keys.ordago-reels`; homelab #471, deployed 2026-12-19; its recovery wakes nobody and still closes the alert). Left: see the next failed reel start a run of Orgánico (`docker logs notify-gateway` on PowerServer names the route).
   - Tried with marked alerts through the gateway: critical and medium push, a recovery does not, a report starts Comunidad, nothing in Telegram.
   - **Every `info` and every `budget:*` is dropped.** Four of the release poller's `info` notices ask something of a person (Apple approved or rejected, never submitted, held, backfills by hand): the Releaser tells those, from `release:status`, with `te_necesita` (its README, 2026-12-16).
   - [x] The day-before preview and its approve button are gone from `ordago-reels` (deployed 2026-12-17, Álvaro's yes): a piece is approved or stopped in «Piezas» or in the panel. Left in Google Cloud, unused: the account `reels-approver` with its GitHub sign-in, and the publisher's right to write to `notify`.

## Left to see

Everything is built and live; each of these only has to be seen once for real. Any agent can take it from here.

- [ ] **The reels publisher's first run without the preview**, 2026-12-17 00:30 (Madrid). Good: the Cloud Run job `reels-publisher` (`ordago-prod`, `europe-west1`) logs `social.reels.run.idle` and no `.failed`. If it fails, the version before is `ordago-reels` bb73ba7. Then «Tú decides 15» comes out that day at 20:00, unless someone stops it.
- [ ] **Comercial's report** says what matters of the clubs' first and cancelled tournaments: Friday 2026-12-18, 08:30.
- [x] **Finanzas's check** of the Google spending: its run of 2026-12-21 said last week's 16,19 € were twice the usual.
- [ ] **The Releaser** tells the founders, with a push, that Apple approved or rejected a version: when 0.51.0 goes to production.
- [x] **A real alert** in Desarrollo («Fallo en Órdago»): several since 2026-12-17 (scheduled tasks, crashes, a reel that did not publish), and each recovery without a message.
- [ ] **A real player report** in Comunidad (with its console link and a push) and **an open-match story** on Instagram: when one comes up. To see whether one was lost: `docker logs notify-gateway` on PowerServer says what it sent and what no agent took.

Then, each with a founder's yes first: remove from Google Cloud what the approve button left (`reels-approver`, its GitHub sign-in, and the publisher's right on topic `notify`). Finanzas's own Google account is in [least-access-per-agent-run.md](least-access-per-agent-run.md).

Outside this plan: the Homelab, Cultuvilla and Professional groups.
