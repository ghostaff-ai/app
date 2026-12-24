# Tabs: open the app, a chat and back, the four tabs

Last pass: 2026-12-23, emulator, one agent and two decisions. **A measurement only,
to prove the tools work here: nothing was changed.** Medians of three plays on a
calm computer (load per core 0.05 to 0.15).

| Step | Late frames | Longest freeze | JavaScript work | Memory | Views |
|---|---|---|---|---|---|
| Open from closed | 5 | 0.05 s | 0.17 s | 138 MB | 94 |
| Open Dirección's chat | 0 | none | 0.21 s | 154 MB | 165 |
| Back to Equipo | 0 | none | 0.05 s | 158 MB | 172 |
| Plan | 0 | none | 0.06 s | 161 MB | 130 |
| Empresa | 0 | none | 0.09 s | 161 MB | 233 |
| Scroll Empresa | 0 | none | 0.02 s | 158 MB | 233 |
| Decisiones | 1 | 0.02 s | 0.11 s | 170 MB | 291 |

## What was wrong

Nothing worth fixing with this data. The longest main-thread frame while opening
is 23 ms, 2 of them work and the rest waiting for Android's window.

## What to fix first

Measure again before fixing anything. Since 2026-12-24 the company this signs in
to is a busy one (`scripts/e2e/smooth-company.mjs`: 15 agents, 42 decisions, 700
messages and 70 photos in Dirección's chat), and **nobody has measured with it yet**:
the table above is from the company of one agent and two decisions, so don't compare
against it. The flow also scrolls Equipo now (`team-scroll`).
