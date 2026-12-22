---
name: local-e2e
description: Use when trying Ghostaff end to end on a Mac against a local stack — signing up a new user, the onboarding, connecting a Claude subscription, chatting with agents that answer with a real model, the company's memory, routines, invitations — or when measuring how fast agents answer. Covers the local engine's stand-ins (no real credential is ever handled), a throwaway record store and the local cron.
---

# Trying Ghostaff end to end, locally

What CI's Maestro flows can't show: real model replies, memory, routines firing, how long a reply
takes. Everything here runs on the developer's Mac; nothing touches beta or prod, and no real key,
token or password is typed anywhere.

## 1. The stack

- Supabase: `pnpm db:start` (project `ghostaff`). If the local DB has drifted from `develop`
  (`supabase migration up` refuses), `pnpm db:reset` brings it back (it wipes local data, so it waits for another worktree's
  e2e run or reset to finish: `scripts/lib/stack-lock.sh`).
- A worktree on `develop` (AGENTS.md, Branches) with `apps/mobile/.env` and `apps/engine/.env`
  copied from the main checkout.
- Metro: `METRO_PORT=81x3 pnpm app:web --clear` in that worktree.
- The engine: `pnpm engine:dev` with the stand-ins below first on its `PATH`.

## 2. Real replies without a credential: two stand-ins on the engine's PATH

The engine runs `claude setup-token` (the owner's sign-in) and `claude -p` (each reply). In a
folder outside the repo, put an executable `claude`:

```bash
#!/bin/bash
# setup-token: a fake sign-in that ends in a fake token. Anything else: this Mac's own Claude Code.
if [ "$1" = "setup-token" ]; then
  echo "https://claude.ai/oauth/authorize?code=true&client_id=local-stand-in"
  # The engine writes the code, then \r. On Linux the terminal turns that into a newline: `IFS= read -r code`.
  IFS= read -r -d $'\r' code
  echo "sk-ant-oat01-LOCALSTANDIN$(date +%s)xxxxxxxxxxxxxxxxxxxxxxxx"
  exit 0
fi
unset CLAUDE_CODE_OAUTH_TOKEN ANTHROPIC_API_KEY
export HOME="/Users/$USER"            # the engine gives each run a throwaway HOME
exec "$HOME/.local/bin/claude" --setting-sources "" "$@"   # no personal CLAUDE.md in the agents
```

Before PR #136 (BSD `script` on macOS) the sign-in also needs a `script` stand-in in the same
folder: `[ "$1" = "-qfc" ] || exec /usr/bin/script "$@"; exec bash -c "${2//stty cols 2000 rows 50;/}"`.

Start the engine with `PATH=<that folder>:$PATH pnpm engine:dev`. In the app, «Claude con tu
suscripción» → «Conectar con Claude» → paste 40 letters and digits as the code
(the engine refuses what doesn't look like one) → connected. Replies then come
from the Mac's logged-in Claude Code, on its owner's plan: keep the number of messages sensible.

`VAULT=memory` forgets the token whenever the engine restarts (tsx watch restarts on every edit
under `src/`): connect again and tap «Usar esta primero» on the new account.

## 3. Memory and routines: a throwaway record store and the local cron

Without a record there is no memory, and without a tick nothing provisions records or fires
routines. `apps/engine/.env.example` has the commands for a throwaway Forgejo
(`FORGEJO_URL`, `FORGEJO_ADMIN_TOKEN`) and `LOCAL_CRON_SECONDS=30`, which makes the engine tick
itself (only with `VAULT=memory`). Within a tick every organisation gets its record; a routine
due now answers in its agent's chat.

Leave `ENGINE_PUBLIC_URL` unset (or `http://localhost:…`): any other address makes the engine
refuse a local web app's connector return (`bad_return`).

## 4. Walking it like a person

- Sign-up codes land in Mailpit: `curl -s 'http://127.0.0.1:54324/api/v1/messages?limit=1'`.
  Use test addresses (`*@<something>.test`).
- A second person in the same browser: open the app at `http://127.0.0.1:<port>` beside
  `http://localhost:<port>` (another origin, another session). Invite from Empresa → Invitar.
- Check at 375×812 and at desktop width (1280×800).
- What can't be finished locally: OAuth connectors (a real account at the maker) and anything on
  our runner (`RUNNER_IDENTITY`).

## 5. Measuring a reply

A reply's row in `messages` has `created_at`, `finished_at` and `steps` (each tool the agent
used). `docker exec supabase_db_ghostaff psql -U postgres -c "select extract(epoch from
finished_at-created_at) secs, steps from messages where author_kind='agent' order by created_at
desc limit 5"` shows how long each took and why (every «Buscando en la memoria» is one more model
round trip).
