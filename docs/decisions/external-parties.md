# External parties: one list, kept in the record, that only an owner changes

**Summary:** People, companies and services outside live in the record's externos/; an owner adds them, or approves an agent's proposal, and no agent writes there itself.
**Binds:** supabase/migrations/20261126800000_external_parties.sql, packages/shared/src/record/externos.ts, packages/shared/src/services/externalParties.ts

## Decisions (Jaime, 2026-11-26)

1. **People are allowed**, but only what they do for the organisation and how to reach them, added or confirmed by a person, never extracted behind anyone's back. The product plan's rule changed with it (ordago-app/business `e29bd28`, Incorporación, «Qué nunca hace»).
2. **Both ways in.** Owners add them by hand in the app, and agents propose the ones they see in mail and invoices, as an OK a person gives through the existing decision model: an action card in the agent's chat and in the deck (`agent_actions`, decision-model.md pull request 3).
3. **One list per organisation**, each party tagged with the departments it works with (`DEPARTMENTS` in `packages/shared/src/models`).
4. **The fields** are the basic ones: kind (person, company or service), name, what it does for the organisation (required), departments, and an optional email, phone and website. No free notes in the app.
5. **The screen** is a row «Con quién trabajáis» right under Personas in Empresa, which opens the list; adding and opening one happen from there.
6. **Only owners** add, change or remove one by hand and confirm an agent's proposal, like every setting (rule 6) and every action card: no new kind of approver. Every member sees the list.

## The file: `externos/<slug>.md`

New format, decided here before any code (AGENTS.md rule 4: the record's formats are ported or decided in a plan, not made up in code). Keys in Spanish, like `por-decidir/`:

```markdown
---
tipo: persona
nombre: Ana López
hace: Hace las ilustraciones de los carteles y de las redes
departamentos: [marketing]
email: ana@ejemplo.com
telefono: "+34 600 000 000"
web: https://analopez.es
alta:
  por: Jaime Rubio
  fecha: 2026-11-26 10:30
  propone: Marketing
---

Free Markdown, optional: what an organisation or Órdago writes by hand (what they made, how they invoice).
Ghostaff keeps it as it is and neither shows nor edits it.
```

- `tipo`: `persona` | `empresa` | `servicio`. `nombre` (1–120 characters), `hace` (1–300) and `tipo` are required; `departamentos` is a list of `DEPARTMENTS` ids, possibly empty; `email`, `telefono` and `web` are optional.
- `alta` is who added or confirmed it and when (Europe/Madrid minute, as `por-decidir/` answers), and `propone` the agent that proposed it, only when one did. It is how decision 1's «added or confirmed by a person» stays visible in the file itself, not only in git.
- `<slug>` is the name folded to `a-z0-9-` (accents dropped), with `-2`, `-3`… when taken. Chosen by the engine when it first writes the file; the name can change later and the file keeps its name.
- A file Ghostaff can't read (no front matter, a required key missing) is skipped and named in the tick's summary, as a bad `por-decidir/` file is; the rest still syncs.
- The reader and writer live in `packages/shared/src/record/externos.ts`, beside `porDecidir.ts`, with the same YAML library. The writer replaces the front matter and keeps the body byte for byte.

## What this binds

- **The record wins**: when someone changed the file meanwhile, the app's change is dropped and the tick's summary says so.
- **The record store's hook refuses `externos/` to every agent**, so an owner's OK is the only way in.
- **Runner agents read the list and don't propose**: they have no settings tools.

**Checked (2026-12-22)** on a local stack with a real model and a record store, since nobody has used it on the beta: an owner adds one and its file appears in `externos/`; Dirección proposes another, the owner's «Aprobar» adds it with who proposed it, and it reaches the record; a member sees both and can't add.
