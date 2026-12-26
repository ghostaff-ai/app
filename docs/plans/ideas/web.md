# The website: ghostaff.ai, what it is, and the pages the platforms ask for

**Priority:** high — the founders are starting the automation consultancy for small companies now (2026-12-15)
**Gate:** Álvaro — a Higgsfield month, for the opening's owner shot (Open decision 4); the founders' photos and one line each
**Next:** the opening in Blender lands (web `feat/story-dusk`: the lights go off, the agents appear); then the owner's shot once Higgsfield is connected; then «Open decisions» 1 and 2

Jaime's request (2026-11-19), with foundable.com/es as a loose visual reference («salvando las distancias»). The direction changed on 2026-12-11 → 16 in the founders' voice notes in the General chat of space «Ghostaff» (beta); «Direction» is that, and it wins over the decisions of 2026-11-21 wherever they differ.

## Direction (founders, General chat, 2026-12-11 → 16)

1. **Ghostaff sells automation consultancy to small Spanish companies, delivered on Ghostaff.** Álvaro (2026-12-11): «una landing muy genérica, casi que más enfocado a consultoría»; «el Happy Robot para pymes»: we understand the business, automate it, and stay as the people to call. The product is the infrastructure underneath; a bigger company with its own cloud can have it built there instead (Jaime, 2026-12-15). Jaime agreed on 2026-12-13 and pushed for it on 2026-12-15 («es la época de que todas las pymes pasen por el aro de la automatización»).
2. **The method, four steps** (Jaime, 2026-12-15): you tell us about your company; we tell you which processes can be automated; we implement them; you pay once they run and you notice the saving (money, time).
3. **The argument is money saved**, not time: a team of agents at about 1,000 € a month against about 3,000 € for an administrative post (Jaime, 2026-12-15). Said with tact: the page talks about the work that nobody wants to do, not about firing anyone (Álvaro, 2026-12-15: «vendernos con delicadeza»).
4. **The first customers:** Gonzalo's company and three more, implementation free, maintenance paid (Jaime, 2026-12-15). Álvaro: «hay que cobrar por todo»; both: charge well. The price is not set yet (open decision 1).
5. **The page is simple and polished** (Jaime, 2026-12-15: «una web muy sencilla, más pro, más bonita»; 2026-12-16: «sobra información»). Fewer sections, one call to action.
6. **The night-office film is dropped from the page** (Jaime, 2026-12-16): it told the self-serve product's story. Any moving picture now serves the hero only (open decision 4).

Dirección (space Ghostaff, 2026-12-16 09:17) drafted the copy from these notes; it is the starting point of «The page». Its question «Ghostaff o Gustav» is a transcription slip: «Gustav», «GulpStar» and «Ghostwriter» in the transcripts are all Ghostaff.

## The page

One page, Spanish at `/` and English at `/en/`, six blocks:

1. **Hero.** «Tu empresa, automatizada. Sin contratar a nadie.» One line: we study how you work, put AI agents on the repetitive work, and you pay once you notice the saving. Button: «Cuéntanos tu empresa». The ghosts, live in 3D, are the visual.
2. **Cómo trabajamos**, the four steps, as the page's spine.
3. **Qué hacen tus agentes**, by department, each with its ghost: Contabilidad (invoices, expenses, banks), Atención (mail and appointments), Marketing (social media), Dirección (what matters, every day). One decision card shows that nothing goes out without you.
4. **El ahorro**: the 1,000 € vs 3,000 € comparison, as an example, not a promise.
5. **Confianza**, one line each: data in the EU, in your company's own space; nothing goes out without your approval; you can take everything with you.
6. **Quiénes somos** (Álvaro and Jaime) and the final call: «¿Cuánto podrías ahorrar? Cuéntanos tu empresa en 15 minutos».

Out of the page: the film, the long FAQ (two or three questions at most, folded), the six-ghost line-up, «Pedir acceso» to an app.

## Open decisions

1. **Prices on the page?** My pick: no figures yet, only «pagas cuando notas el ahorro»; the price is said in the first conversation until the first four customers set it. Dirección is drafting a pricing proposal (2026-12-16).
2. ~~**Where «Cuéntanos tu empresa» goes.**~~ Decided (Jaime, 2026-12-19): a form at `/empieza` (`/en/start`), four questions one at a time (what the company does, how many they are, what takes their time, how to reach them), posted to the engine's `POST /leads` on beta (`apps/engine/src/leads.ts`, `LEADS_ORG=ghostaff`), which keeps the lead for 180 days and posts it as Dirección in space Ghostaff, at `te_necesita`. The mail stays in the footer.
3. **Customer cases.** Gonzalo's company as the first one once it runs, with his yes.
4. **The opening: the owner leaves, the ghosts appear** (Álvaro, 2026-12-26). The render is Blender, not Higgsfield, and stays so (Álvaro likes it; «3D», not the flat pictures of the mock). The first scroll ends the working day: the rooms' lights go off and the agents appear, all in Blender (web `docs/story.md`). Still to do: the owner of the company leaving the building, made with Higgsfield as image-to-video from a frame of our render, ending exactly on the render's first frame, in both cuts (16:9 and 9:16), turned into frames the scroll plays; the footer's «made with AI» note comes back with it. A generic person, never a real one. Cost: one month of the cheapest plan without a watermark (about 19 $, check before paying), then cancel; nothing paid yet. Higgsfield is a claude.ai connector now: Álvaro signs in through its link, no command.
5. **«Entrar»** in the header (to `/app`) stays for customers, quieter than the main call.

## Decisions still standing (Álvaro, 2026-11-21)

1. **A repo of its own, `ghostaff-ai/web`** (Astro, static), with the brand's tokens and ghost models.
2. **Astro on Firebase Hosting** in `ghostaff-prod` (below).
3. **Founders:** a real photo, name, role and one line each, with their ghost; placeholders until they send them.
4. **Legal pages built in the site, not published** until complete and reviewed (`LEGAL_PUBLISHED` in `src/legal/index.ts`; the controller is Álvaro as autónomo until the SL exists).
5. **Spanish and English from the first day** (`/` and `/en/`).
6. **The app's ghosts live in 3D** where the page shows the team. Higgsfield's terms (2026-10-23) leave us the outputs and commercial use but may train on them, so only our own ghost pictures go in.

## What to take from the reference (foundable.com/es)

Steps that advance with the scroll, real work rather than features, an FAQ that answers «does it act without my approval?», sober tokens (one accent, a dark pill button, light and dark themes), gentle motion that respects reduced motion. **To avoid:** a wall of borrowed logos (we have none), a mega-menu, a prompt box in the hero that collects text from strangers.

## Paid tools and their credits

- **Higgsfield:** not paid yet (Álvaro, 2026-12-15). Subscription credits expire at the end of each billing month and stay usable until the paid period ends after cancelling; bought packs last 90 days.
- **Tripo** (made the app's ghosts): cancelled on 2026-11-21; its credits lapsed on 2026-12-14. New ghosts (the founders') need a new month.

## Where it lives and how it is served

Research of 2026-11-19 (list prices):

| Option | Served from | Cost for a small site | Domain and TLS | Fits «data in the EU»? |
|---|---|---|---|---|
| **Firebase Hosting** (static) | Google's global CDN; visitor IP logs kept by Google «a few months», not choosable | Free tier covers it (10 GB stored, 360 MB/day) | Automatic | Yes for public static pages (no customer data). A form or analytics must go elsewhere (below) |
| Cloud Storage bucket in the EU + load balancer + Cloud CDN | Our bucket in the EU; CDN caches worldwide | About 18 USD/month (the load balancer's forwarding rule) | Managed certificate | Yes, logs in our project |
| Cloud Run in europe-west1 | Our region | About 18 USD/month with a load balancer (direct domain mapping is Preview) | Managed certificate | Yes, but a container for static HTML is complexity for nothing |
| Vercel / Netlify | US companies, global edge | Free to 20 USD per user a month | Automatic | No for forms and analytics (no documented EU storage) |

**Chosen:** the static site on **Firebase Hosting** in `ghostaff-prod`; a form posts to the engine in `europe-west1` (open decision 2); no analytics at first (self-hosted Umami in the EU later; never Google Analytics).

## Steps

1. ~~Legal and home, plain~~ — built (ghostaff-ai/web #1–#7); the legal pages wait for review before `LEGAL_PUBLISHED`.
2. **The consultancy home** («The page»), on a branch, previewed by Jaime, then merged.
3. ~~**The form** behind «Cuéntanos tu empresa»~~ — built: ghostaff-ai/app #363 (engine), ghostaff-ai/web #13 (page).
4. **Domain verification**: ghostaff.ai in Google Search Console for the OAuth consent screen; the same pages linked from Google's, Meta's and TikTok's app settings, once the legal pages are published.
