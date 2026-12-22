# Desarrollo: Ghostaff's own agent that builds Ghostaff

**Summary:** Organisation Ghostaff's Desarrollo builds this repo at night on our runner and lands its own pull requests on green CI, never UI, deploys or secrets.
**Binds:** apps/sync/projects/ghostaff/agentes/desarrollo.yaml

**Context.** «Ghostaff uses Ghostaff» (AGENTS.md): the agents that build this repo run through the platform as organisation Ghostaff.

## Decisions (Álvaro, 2026-12-08)

- **Department:** Producto, as Órdago's Desarrollo; no «Tecnología» yet.
- **How much it does alone:** it lands its own pull requests with `pnpm pr:land` on green CI. Never UI, deploy or environment scripts, `.github/workflows/`, `.agents/`, `main`, secrets or `Breaking-Client:`.
- **Engine:** our runner (`apps/runner`), not `ghostaff-ai/agents`.
- **Ghostaff's own Producto waits**: its access to the platform's data is designed first.
- **For customers later**: the same agent for a small organisation's website, form or automation.

## Its Claude sign-ins are copies

Álvaro, 2026-12-09: Órdago's three sign-ins on the beta (Álvaro - Gmail, Jaime - Ghostaff, Álvaro - Ghostaff) were copied into Ghostaff's vault. Each is a one-year `setup-token` that never refreshes, so **revoking or replacing one means doing it in both organisations**, and both share that subscription's limits. No product path copies a sign-in: a customer signs in again in each organisation.

**Seen on the beta (2026-12-22):** it runs every night; since 2026-12-18 it has found almost nothing approved to build. Its own ghost was never made.
