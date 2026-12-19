# The website: ghostaff.ai, what it is, and the pages the platforms ask for

**Priority:** high — the founders are starting the automation consultancy for small companies now (2026-12-15)
**Gate:** Álvaro — his read of the rebuilt home (live on ghostaff.ai since 2026-12-19, web #8–#11; Jaime's mock: claude.ai/artifact/2f25vrJ42Xd4FQeqzR9ag8); the founders' photos and one line each
**Next:** what Álvaro asks after looking at the live home; then «Open decisions» 1 and 2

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
2. **Where «Cuéntanos tu empresa» goes.** My pick: a short form on the page (name, company, what takes most time, a phone or mail) posted to the engine in `europe-west1`, which opens a thread for Dirección in space Ghostaff, so a lead is handled in Ghostaff like any other work («Ghostaff uses Ghostaff»). Alternatives: a mail to `hola@ghostaff.ai` (today), or a booking calendar (needs an EU-hosted one). Until it is built the button keeps writing to `hola@ghostaff.ai`.
3. **Customer cases.** Gonzalo's company as the first one once it runs, with his yes.
4. **A moving hero, and Higgsfield.** The page works without it (the live 3D ghosts). If wanted: Higgsfield Starter (about 19 $, 270 credits a month, no watermark on any paid plan) buys one hero shot in two or three takes; Plus (about 59 $, 1,200 credits) a short sequence. Pay one month, spend it, cancel: credits expire monthly. Nothing paid yet (Álvaro, 2026-12-15).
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
3. **The form** behind «Cuéntanos tu empresa», once open decision 2 is taken (engine route + a thread in space Ghostaff).
4. **Domain verification**: ghostaff.ai in Google Search Console for the OAuth consent screen; the same pages linked from Google's, Meta's and TikTok's app settings, once the legal pages are published.
