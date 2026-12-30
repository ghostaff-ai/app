# The agent stopped waiting for the person after five minutes

**When:** seen 2026-12-27 and 2026-12-28 on beta (Empleo's runs). Since the live view shipped.
**Fix:** `apps/runner/src/browser.ts` (`mcpServersConfig`), `HANDOFF_CALL_MS` in `apps/runner/src/handoff.ts`.

## What happened

A hand-off may last 40 minutes. At 300 s the agent's `necesito_persona` failed while the person still had the browser, so
it never got «hecho»: it waited in a loop of its own, or gave the application up.

Claude Code has two limits on an MCP call. `MCP_TOOL_TIMEOUT` is the whole call's, and the runner set it to 45 minutes.
The other is on silence: a call to an HTTP server with no answer and no progress notification for 5 minutes is dropped
(`CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT`; 30 minutes for a stdio server). The `: keepalive` comments the runner writes on the
answer keep the connection open but are not progress, so they did not count.

Our own harness had its own cut, at 15 minutes (`CALL_MS`).

## Why nothing caught it

The test checked that the variable was set, not that a call lasts. No test ran the real Claude Code for over 5 minutes.

## The fix

The `ghostaff` server has a `timeout` of 45 minutes in the MCP config of a run with a browser. In Claude Code a server's
`timeout` raises both limits, and our harness reads the same field, so one value covers both. `MCP_TOOL_TIMEOUT` is gone.

`apps/runner/test/browser.test.ts` checks the value. Raising Claude Code's version can change what it means: check then
that a silent call still outlives 5 minutes.
