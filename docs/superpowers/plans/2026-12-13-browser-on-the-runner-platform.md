# A browser on the runner (platform) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any agent on our runner may get a headless browser, a record cloned only in the paths it may see, and leave to write chosen paths of `memoria/empresa/`.

**Architecture:** Three per-agent columns (`browser`, `record_paths`, `company_paths`) flow from `agents` through `RunnerAgent` and `RunSpec` to the runner. With `browser`, the runner adds a stdio Playwright MCP server to the MCP config it already writes. With `record_paths`, it clones the record sparsely, withholds the record's credentials from `agente`, and pushes as root when Claude Code ends. `company_paths` widens the prompt's memory rule and the record store's pre-receive hook.

**Tech Stack:** TypeScript (pnpm monorepo), vitest 4, Supabase migrations, git sparse checkout (no-cone), `@playwright/mcp`, Chromium from the runner image.

**Spec:** `docs/plans/ready/browser-on-the-runner.md` (section «Design» 1 and «What it may write»). This plan is slice 1 plus the write permission; Empleo itself (slices 2–3: yaml, skills, its record files) is a separate plan.

## Global Constraints

- `browser` defaults to off; a run whose agent lacks it never sees the browser's tools.
- Fresh browser profile per run, deleted at its end; nothing persists between runs.
- The MCP server and Chromium run as `agente`, never root; Chromium keeps `--no-sandbox` (the container is the boundary, Dockerfile:41-45).
- With `record_paths`, files outside them are never on disk in that run, and `agente` holds no credential for the record (enforced by the runner, not the prompt).
- `company_paths` grants writes under `memoria/empresa/` only for the listed paths; the main agent keeps writing all of it.
- Prompt text is Spanish, matching `memoryGuide` (`apps/engine/src/runner.ts:1170-1183`) and `runMemoryLines` (`apps/engine/src/memory.ts:166`).
- New migration timestamp > `20261214200000` (`scripts/check-migration-order.sh`).
- Pin `@playwright/mcp` with a Dockerfile `ARG`, like `CLAUDE_CODE_VERSION` (Dockerfile:10, 38-39).
- `pnpm check` green at every commit.

## Review Focus

1. **A path list that tries to escape** (`../`, absolute, `.git/`): refused at import and at `readSpec`, never reaching git. → Task 1 test `rejects escaping paths`, Task 4 test.
2. **The agent reaching other record files through git** (`git show origin/main:memoria/empresa/salud.md`, `git fetch`): fails, no credential. → Task 5 test `sparse run cannot fetch withheld blobs`.
3. **Someone pushed to the record during the run**: root's final push rebases and succeeds; on a conflict the run reports failure and keeps the commits in the transcript bundle path that pauses already use, never force-pushes. → Task 5 test `final push rebases over a concurrent commit`.
4. **`company_paths` given as a directory without the trailing slash, or a file**: `trabajo` must not match `trabajo-viejo.md`; `respuestas.md` matches only that file. → Task 3 tests.
5. **An agent with `browser` but no `record_paths`**: allowed (a platform choice for other customers), works with the whole record. → Task 4 test.

---

### Task 1: Columns and their validation

**Files:**
- Create: `supabase/migrations/20261214300000_agent_browser_paths.sql`
- Modify: `packages/shared/src/record/agents.ts` (next to `AgentRepo`/`AgentSecrets`, :14, :37)
- Test: `packages/shared/test/agentPaths.test.ts`

**Interfaces:**
- Produces: columns `agents.browser boolean not null default false`, `agents.record_paths text[]` (null = whole record), `agents.company_paths text[] not null default '{}'`; `parseRecordPaths(v: unknown): string[] | null` and `parseCompanyPaths(v: unknown): string[]`, both throwing `Error` on bad input, exported from `@ghostaff/shared`.

- [ ] **Step 1: Write the failing tests** — `parseRecordPaths(null) === null`; accepts `['memoria/empresa/trabajo/', 'cv/', '!cv/recibidos/', 'memoria/empresa/jaime.md']`; `rejects escaping paths`: each of `'../x'`, `'/etc'`, `'.git/'`, `'a/../b'`, `''` throws. `parseCompanyPaths(['trabajo/', 'respuestas.md'])` returns it; a `!` pattern or escaping path throws (company paths are relative to `memoria/empresa/`, no negation).
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/shared exec vitest run test/agentPaths.test.ts` — FAIL (not defined).
- [ ] **Step 3: Implement** both parsers; migration with three `alter table public.agents add column …` in the style of `20261207200000_fill_spare_credit.sql:10` (no grant/RLS change: writes are service-role only, `20261117000000_agents.sql:28`).
- [ ] **Step 4: Run** the test file and `bash scripts/check-migration-order.sh` — PASS.
- [ ] **Step 5: Commit** `feat(agents): browser, record_paths and company_paths columns`.

### Task 2: From the row to the spec, and the prompt

**Files:**
- Modify: `apps/engine/src/jobsStore.ts:161-191` (`RUNNER_AGENT`, `RunnerAgentRow`, `toRunnerAgent`)
- Modify: `apps/engine/src/runner.ts:51-81` (`RunnerAgent`), `:211-243` (`RunSpec`), `:1313-1348` (`runSpec` return), `:1170-1183` (`memoryGuide`)
- Modify: `apps/engine/src/memory.ts:204-207` (`runMemoryLines`)
- Test: `apps/engine/test/runner.test.ts` (extend `spec()` helper :63 and `describe('POST /runs/:id/spec')` :544)

**Interfaces:**
- Consumes: Task 1 columns and parsers.
- Produces: `RunnerAgent.browser: boolean`, `.recordPaths: string[] | null`, `.companyPaths: string[]`; `RunSpec.browser: boolean`, `RunSpec.record.paths: string[] | null` (on `RunRecordAccess`, :319).

- [ ] **Step 1: Failing tests** — spec of an agent with `browser: true, recordPaths: ['cv/']` has `browser === true` and `record.paths` deep-equals `['cv/']`; default agent has `browser === false`, `record.paths === null`. Prompt of a non-main agent with `companyPaths: ['trabajo/', 'respuestas.md']` contains `memoria/empresa/trabajo/` and `memoria/empresa/respuestas.md` as writable and still says the rest is not; prompt of an agent with `recordPaths` contains `El push lo hace el runner al acabar: no hagas push.`
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/engine exec vitest run test/runner.test.ts` — FAIL.
- [ ] **Step 3: Implement.** `memoryGuide`/`runMemoryLines`: for a non-main agent with company paths, replace «No la cambias…» with `Puedes escribir en ${paths}; el resto de \`memoria/empresa/\` no lo cambias: …` (keep the existing tail naming `MAIN_AGENT_NAME`). Add the push line when `recordPaths` is set.
- [ ] **Step 4: Run** the file — PASS.
- [ ] **Step 5: Commit** `feat(runner-spec): browser and record paths in the spec; company paths in the prompt`.

### Task 3: The record store's hook honours `company_paths`

**Files:**
- Modify: `apps/engine/src/recordHook.ts:20-75` (`HookAgent`, `preReceiveHook`, rule :59)
- Modify: `apps/engine/src/recordProvision.ts:12-29` (`RecordAgent`, `hookAgents`), `apps/engine/src/recordStore.ts:386-396` (`recordAgentsOf` selects `company_paths`)
- Test: `apps/engine/test/recordHook.test.ts`

**Interfaces:**
- Produces: `HookAgent.companyPaths: string[]` (empty = none; main agent keeps `writesCompany: true`).

- [ ] **Step 1: Failing tests** (real bare repo, as the file does): agent with `['trabajo/', 'respuestas.md']` may push `memoria/empresa/trabajo/x.md` and `memoria/empresa/respuestas.md`; is denied `memoria/empresa/salud.md`, `memoria/empresa/trabajo-viejo.md` and `memoria/empresa/respuestas.md.bak`; agent with `[]` is denied all of `memoria/empresa/` as today.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/engine exec vitest run test/recordHook.test.ts` — FAIL.
- [ ] **Step 3: Implement**: per agent, emit a shell `case` on `$f` for its allowed `memoria/empresa/<p>*` (directory) or `memoria/empresa/<p>` (exact file) before the existing deny; quote paths (they are validated by Task 1).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(record-hook): company paths an agent may write`.

### Task 4: The runner reads the spec and serves the browser

**Files:**
- Modify: `apps/runner/src/lib.ts:12-52` (`RunSpec`), `:184-209` (`readSpec`), `:214-225` (`claudeArgs`)
- Create: `apps/runner/src/browser.ts`
- Modify: `apps/runner/src/main.ts:366-383` (MCP config), `:511` (cleanup)
- Modify: `apps/runner/Dockerfile` (ARG `PLAYWRIGHT_MCP_VERSION`, global install next to :38-39)
- Test: `apps/runner/test/lib.test.ts`, `apps/runner/test/browser.test.ts`

**Interfaces:**
- Consumes: `RunSpec.browser`, `RunSpec.record.paths` (Task 2).
- Produces: `browserServer(profileDir: string, outputDir: string): { name: 'playwright'; config: { type: 'stdio'; command: string; args: string[] } }`; `BROWSER_TOOL = 'mcp__playwright'`; `mcpConfig` merges `{ghostaff?, playwright?}` into one `mcpServers` object.

- [ ] **Step 1: Failing tests** — `readSpec` keeps `browser` (default `false` when absent) and `record.paths`, and throws on a path Task 1's parser rejects; `claudeArgs` with browser includes `mcp__playwright` in `--allowedTools` and `--mcp-config`; with browser and no account tools the config has only `playwright`; `browserServer` args contain `--headless`, `--isolated`, `--no-sandbox`, `--executable-path /usr/bin/chromium`, `--user-data-dir <profileDir>`, `--output-dir <outputDir>`; an agent with `browser` and `paths: null` is valid (Review Focus 5).
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/runner exec vitest run test/lib.test.ts test/browser.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Profile and output dirs under a `mkdtemp` owned by `agente`, removed in the same `finally` as `mcp.json`. Dockerfile: `npm install -g "@playwright/mcp@${PLAYWRIGHT_MCP_VERSION}"` pinned to the release current at implementation (write it in the ARG); no Playwright browser download (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`), Chromium comes from apt.
- [ ] **Step 4: Run** — PASS; then `docker build -f apps/runner/Dockerfile .` and inside it, as `agente`, `mcp-server-playwright --help` exits 0.
- [ ] **Step 5: Commit** `feat(runner): a headless browser for agents that have it`.

### Task 5: Sparse record, no record credential, root pushes

**Files:**
- Create: `apps/runner/src/sparse.ts`
- Modify: `apps/runner/src/main.ts:389-397` (clone), credential helper (the one `credential.helper "!node HELPER port"` reaches) to refuse the record's URL when the spec is sparse, and after Claude Code exits (before the report) the root push
- Test: `apps/runner/test/sparse.test.ts` (real git, modelled on `apps/runner/test/work.test.ts`)

**Interfaces:**
- Consumes: `RunSpec.record.paths`.
- Produces: `sparseCloneArgs(url: string, dir: string): string[]` (`clone --quiet --filter=blob:none --no-checkout`), `sparsePatterns(paths: string[]): string` (one no-cone pattern per line, each anchored with a leading `/`; `!` kept), `pushAsRoot(dir: string, token: string): Promise<'pushed' | 'nothing' | 'conflict'>`.

- [ ] **Step 1: Failing tests** — after a sparse clone of a fixture repo with paths `['keep/', '!keep/secret/']`, `keep/a.md` exists and `other/b.md`, `keep/secret/c.md` do not; `sparse run cannot fetch withheld blobs`: as the agent (no credential), `git show origin/HEAD:other/b.md` fails; `final push rebases over a concurrent commit`: a commit pushed to the remote mid-run in `other/` is rebased under the agent's commit and `pushAsRoot` returns `'pushed'`; a conflicting change returns `'conflict'` and the remote is unchanged (no force).
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/runner exec vitest run test/sparse.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Clone and `sparse-checkout set --no-cone --stdin` and `checkout` run as root with the token, then `chown -R agente` the clone; set `remote.origin.promisor=false` and drop the partial-clone filter config so the agent's git never lazily fetches. Root's push uses the token only in its own process (`-c http.extraHeader`), `-c safe.directory=<dir>`, `pull --rebase` then `push`. `'conflict'` makes the report a failure saying so; the commits stay in the snapshot bundle the pause path already writes (`architecture.md` rule 7).
- [ ] **Step 4: Run** — PASS; `pnpm check` — PASS.
- [ ] **Step 5: Commit** `feat(runner): a record cloned only in the agent's paths, pushed by the runner`.

### Task 6: Founders' CLI, docs

**Files:**
- Modify: `apps/sync/src/agents.ts:61-98` (`ImportedRunnerAgent`), `:115-129` (`AgentYaml`: `navegador`, `rutas_registro`, `escribe_empresa`), `:228-252` (`onOurRunner`)
- Modify: `docs/architecture.md` (runner section, the agents' runner table :55-60, the record store's hook), `docs/plans/ready/browser-on-the-runner.md` (`Next:` → slice 2)
- Test: `apps/sync/test/agents.test.ts`

**Interfaces:**
- Consumes: Task 1 parsers.

- [ ] **Step 1: Failing test** — a yaml with `navegador: true`, `rutas_registro: [cv/]`, `escribe_empresa: [trabajo/]` imports as `browser: true, record_paths: ['cv/'], company_paths: ['trabajo/']`; a bad path fails the import.
- [ ] **Step 2: Run** `pnpm --filter @ghostaff/sync exec vitest run test/agents.test.ts` — FAIL.
- [ ] **Step 3: Implement** the mapping; update the docs listed.
- [ ] **Step 4: Run** `pnpm check` — PASS.
- [ ] **Step 5: Commit** `feat(sync): browser and record paths from an agent's yaml; docs`.

### Task 7: First real run on beta

- [ ] **Step 1:** After the land and the beta deploy (CI), give a test agent of organisation Ghostaff `browser: true` and `record_paths: ['memoria/agentes/<slug>/']`; ask it to open `https://example.com` and post a screenshot from `~/outbox/`.
- [ ] **Step 2: Verify** the run is `done`, the image is in its chat, its clone held only that path (the transcript's `ls`), and `git show HEAD:memoria/empresa/…` failed in it. Set `Next:` in the spec to slice 2 with the date.
