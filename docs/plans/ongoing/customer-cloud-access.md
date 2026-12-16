# A customer's Google Cloud, reached as that organisation's own service account

**Priority:** high — Órdago's agents read BigQuery and write buckets in `ordago-prod`, and none of that can move to Ghostaff without it, and every other Google Cloud use must not share one identity across customers as Vertex did
**Gate:** none
**Next:** build «App, data» (Conexiones → Datos → Google Cloud) as decision 8 says: «Comprobar» checks the resources each agent declares, plus a folded «Añadir recurso» row; the billing project picked on the page. Production's `setup-env.sh prod` comes with the first release (environments.md)

The design is in [architecture.md](../../architecture.md#a-customers-google-cloud); this plan is the work. Jaime (2026-11-24): Órdago runs on Ghostaff as any customer would, and a customer with data in its own BigQuery can give an agent that data without Ghostaff holding one identity that reaches every customer.

## Decisions

1. **One service account per organisation**, `org-<first 24 hex digits of its id>@ghostaff-tenants-<env>.iam.gserviceaccount.com`, created when an owner first connects Google Cloud. The agents set to it share its grants (Jaime, 2026-11-24); an agent may have none, or one of its own (Álvaro, 2026-12-16, [least-access-per-agent-run.md](least-access-per-agent-run.md)).
2. **The accounts live in `ghostaff-tenants-beta` and `ghostaff-tenants-prod`**, where the engine is service-account admin and nothing else, so that role cannot reach `engine@`, `runner@` or `deployer@` (Jaime, 2026-11-24).
3. **The engine grants itself token creator on each account it creates**, on that account only. `runner@` gets nothing.
4. **A run gets a one-hour access token** in its spec, beside the record's, with an endpoint to renew it for longer runs (as `POST /runs/:id/record-token`).
5. **The grant is checked as the organisation's account**, with its own token, never as `engine@`.
6. **Vertex AI for chat moves to the same account**: one Google Cloud identity per organisation serves both Claude on Vertex and the agents' data. No Vertex connection existed on beta or production (checked 2026-11-24), so nothing had to be reconnected.
7. **The account lasts as long as the organisation**, not the connection: a customer who removes Vertex and adds it again keeps their grants. It goes with the organisation, once deleting an organisation exists.
8. **«Comprobar» checks what the agents declare, and «Añadir recurso» for the rest** (Álvaro, 2026-12-09, /advance decision 14, option C): each agent carries the Google resources it needs (set when it is drafted, or when it hits a 403), and «Comprobar» checks exactly those and says which agent needs what; a quiet «Añadir recurso» row takes anything no agent declared yet. The billing project is chosen on the page from the projects the account can see, defaulting to the first one granted, so a run's project no longer depends on a Vertex connection.

## Tasks

- [x] **Tenants project** (`feat/customer-cloud-access`): `scripts/setup-env.sh` creates `ghostaff-tenants-<env>` (`TENANTS_P` in `scripts/env.sh`) with only `iam` and `iamcredentials`, and makes `engine@<env project>` its service-account admin; `deploy-engine.sh` passes `TENANTS_PROJECT`. **Not run yet** on either environment.
- [x] **Database**: `cloud_accounts` (organisation, email, Google's unique id), closed to every app role, pgTAP `cloud_accounts.test.sql`.
- [x] **Engine** (`apps/engine/src/cloudAccounts.ts`): creates the account once (a half-done attempt is finished by the next; an account with its name made for another organisation is never adopted), lets only the engine act as it, mints one-hour tokens. `POST /cloud-account` gives an owner the email, creating it if need be; `GET /identity` (the shared `engine@`) is gone.
- [x] **Engine, chat**: Vertex is checked and called as the organisation's account (`server.ts` `checkVertexAs`, `chatStore.ts` `writerFactory`).
- [x] **App**: the Vertex form shows the organisation's own account to grant.
- [x] **Set up beta** (2026-11-24, PR #66 merged): `ghostaff-tenants-beta` created by `setup-env.sh beta`, `engine@ghostaff-beta` its service-account admin and nothing else there (checked).
- [ ] **Set up production**: `bash scripts/setup-env.sh prod`, before the first release deploys production's engine. Try Claude on Vertex on the beta with a real project.
- [x] **Runs** (`feat/runner-google-token`): the spec carries `google: { account, project, token, expiresAt }` (null without an account, or while Google is not ready to let the engine use it: the run goes on without Google Cloud); a fresh token per run (`mintCloudToken`, `RunnerDeps.cloudToken`); `POST /runs/:id/google-token` renews it (spec fetched, nonce, still running). The project is the organisation's Vertex connection's: there is no Google Cloud connection «for data» yet (App, data), and without one the prompt tells the agent to name the project in each command. The prompt names the account.
- [x] **Runner**: the image has the Google Cloud CLI 594.0.0 (`gcloud`, `bq`; the image grows to about 2.2 GB); root writes the token to `/tmp/ghostaff-gcloud-*/token` (folder 0711 root, file 0640 root:agente), renews it every half minute once it is within five minutes of its end, and points the agent at it with `CLOUDSDK_AUTH_ACCESS_TOKEN_FILE` (plus `CLOUDSDK_CORE_PROJECT` when there is a project). Checked in the built image: `bq query` as `agente` works with only that file, and `agente` can neither list the folder nor overwrite or delete the file. The token is among the run's secrets, so reports redact it.
- [ ] **App, data.** Conexiones → Google Cloud for data (not only Vertex): the account's email, the commands to grant it (copyable), «Comprobar» (asked as the account: `testIamPermissions`, BigQuery `datasets.get`) and what it found, and a line for organisations whose policy restricts sharing to their own domain. Mockup shown to Jaime 2026-11-26: Conexiones → Datos → Google Cloud (its accesses and when last checked); the account with copy, two numbered console steps and a `gcloud` alternative; «Comprobar» listing each resource as can query / can read / no access, who uses the account, and the domain-restriction note. What «Comprobar» checks and where the billing project is chosen: decision 8.
- [ ] **Órdago as the first customer.** Started 2026-11-26: the account made on the beta and granted Comercial's two (job user on `ordago-agents`, reader on `ordago-prod.agentes.organizadores`); then for SEO, Producto and Dirección (2026-11-26): reader on the dataset `ordago-prod:ordago_bi`, token creator on `search-console-reader@ordago-prod`, object viewer on `gs://ordago-agents-transcripciones`; the rest as each agent moves ([ordago-agents-in-ghostaff.md](ordago-agents-in-ghostaff.md)). In `ordago-prod` and `ordago-media`, grant Órdago's account the union of what the agents' accounts hold today ([ordago-agents-in-ghostaff.md](ordago-agents-in-ghostaff.md#what-each-agent-needs)), and check it from the app.

## Later

- Workload Identity Federation for customers on AWS or Azure.
