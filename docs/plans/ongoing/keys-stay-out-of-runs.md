# An agent's keys stay out of its runs

**Priority:** high — a blocker of the first production release (Álvaro, 2026-12-23)
**Gate:** none
**Next:** after both slices deploy, check the first beta runs of agents with a Meta or ElevenLabs key: the maker answers, and the variable in the run is a stand-in

**Goal:** a run uses its agent's keys without ever holding them, so nothing it reads can make it give one away.

## What a run could read before this

Checked in the code and on beta (2026-12-23).

| Secret | How the run gets it | For | Life |
|---|---|---|---|
| The agent's keys (`agents.secrets`) | Variables of its environment (`agentEnv`) | A maker's API (ElevenLabs, Meta), a mailbox | Until someone replaces them |
| A token per repo (the record, `agents.repos`) | git's credential helper and `gh`, from the runner on 127.0.0.1. An agent with `record_paths` gets none for the record | Clone, push, pull requests | An hour at most, that repo only |
| The Google Cloud token | A file and the metadata server on 127.0.0.1 | `gcloud`, `bq`, Google's libraries | An hour, that service account only |
| The tool servers' bearers, the AI placeholder | The MCP config, the environment | The run's own servers on 127.0.0.1 | Useless outside the run |

A run cannot read: the Claude subscription or AI key (`claudeProxy.ts`), the connected accounts and mailboxes (the engine uses them), the run's nonce, a hand-off's relay token, the emulator's secret. The runner's own Google identity has no role.

## Design: the runner uses the key, the run holds a stand-in

What `claudeProxy.ts` does for Claude, for every maker Ghostaff knows (`keyCheck.ts` already names two, ElevenLabs and Meta).

1. The variable keeps its name but holds a **stand-in** made for that run. The scripts agents have today work unchanged.
2. The runner (root) is the run's HTTPS proxy (`HTTPS_PROXY`). A connection to any other host is passed on unread. One to a maker's own API ends at the runner, with a certificate made for the run, whose authority the run trusts and whose signing key is deleted once used.
3. There the runner puts the real key in place of the stand-in, **only where that maker reads its key** (ElevenLabs: the `xi-api-key` header; Meta: the `Authorization` header, and `access_token` in the query or a form). Anywhere else the stand-in stays a stand-in: a key is never put into content.
4. What comes back is cleaned: the key itself, and any other key the maker answers with, becomes a stand-in too (Meta gives a page's token, which Orgánico's scripts use: its stand-in works the same way).
5. Only the calls agents use a maker for carry the key: for ElevenLabs, by the first part of the path; for Meta, content, its figures and its ads, by the edge, with the fields in the query or a form and one call at a time. The rest, such as those that manage the account's keys or people, are refused, and so is deleting. The list is of paths: what a read asks for inside an allowed one is the maker's to limit. A new use is added to the list in `keyProxy.ts`.
6. A key that comes without its maker but is written as one of a known maker's is held all the same.

**Where the key may go is ours, not the agent's:** the maker's hosts are written in the code. The engine says which maker a key is for, from the key's own row (`org_secrets`), which only a person changes: its maker or, without one, the words of its name and label. A key with «Meta» in its name that is another maker's is then held too, and works nowhere: its row must say its maker.

**It fails closed.** The runner says it holds keys when it asks for the run's spec, and the engine gives a maker's key to no other. If the proxy cannot start, the run stops and says so; it never falls back to the real key. A tool that ignores the proxy sends the stand-in, and the maker refuses it.

**What it does not do:** a misled agent can still *use* its key during its run for what the maker allows, as any tool it has. That is limited by what the key was made for, and by the agent's other limits ([least-access-per-agent-run.md](least-access-per-agent-run.md)).

Rejected:
- **The engine makes the call.** Every script would change to a new tool, and audio would travel through the engine. The runner's root already holds the Claude token under the same boundary.
- **The makers' names pointed at the runner in `/etc/hosts`.** Cloud Run manages that file and does not document that it can be changed.
- **Limiting the network of the run's user.** It needs a kernel permission Cloud Run does not give.

## Slices

1. [x] **The runner's key proxy** (`apps/runner/src/keyProxy.ts`). A key that comes with its `maker`, or is written as one's, gets a stand-in.
2. [ ] **The engine names each key's maker** in the run's spec, and tells the agent its variable only works towards that maker.
3. [ ] **No agent keeps a mailbox's password as a variable**: they have the mailbox's tools; the variable is only the fallback ([mail-from-direccion.md](mail-from-direccion.md), slice 3e and f). A person's step.
4. [ ] **A key of a maker Ghostaff doesn't know** still reaches the run as it is. Decided, below: not from the first production release.
5. [ ] **GitHub's tokens, the same way**: `github.com` and `api.github.com` through the proxy, a stand-in from the credential helper. After slice 2 has worked in real runs, since it puts every agent with a repo behind the proxy.
6. [ ] **Google's token, the same way.** Last: many hosts, and the token already lives an hour and opens one account.

**What each breaks.** 1 and 2: a tool that ignores `HTTPS_PROXY` or brings its own list of authorities stops reaching ElevenLabs or Meta (Órdago's scripts, all Python's `urllib`, do neither); a Meta call signed with `appsecret_proof`, or with a multipart or JSON body, is refused (none today: uploading a video to Meta's ads, and its search of places for them, would need more, and no agent here does it); a maker's answer in text comes whole, not as it is written; every program in node that uses `fetch` prints that its proxy support is experimental. The browser does not go through the proxy, and has no key. 5: nothing expected in git or `gh`.

**Old and new together.** CI deploys the runner first. With an old engine, a new runner holds the keys it knows by how they are written and gives the rest as before. An old runner with a new engine gets no run for an agent with a maker's key: the run ends as failed, so the runner is rolled back only together with the engine.

## Decided (Álvaro, 2026-12-23)

- **A key of an unknown maker** (slice 4): from the first production release a run gets only keys Ghostaff can hold back from it; any other stays stored and Claves says it can't be used yet. He sees the wording before it ships. Not chosen: asking the owner which address a key is for, a new field in Claves.
- **The mailbox password** (slice 3) comes off once the proof of mail-from-direccion.md 3e is seen, not before.
