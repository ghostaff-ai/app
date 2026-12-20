// Our harness's MCP client (harness/mcp.ts) against a stdio server that only says what it was started with.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { browserServer } from '../src/browser';
import { mcpTools } from '../src/harness/mcp';

const SERVER = `import json, os, sys
for line in sys.stdin:
    m = json.loads(line)
    if "id" not in m: continue
    if m["method"] == "initialize": r = {"protocolVersion": m["params"]["protocolVersion"], "capabilities": {"tools": {}}, "serverInfo": {"name": "env", "version": "1"}}
    elif m["method"] == "tools/list": r = {"tools": [{"name": "env", "inputSchema": {"type": "object"}}]}
    else: r = {"content": [{"type": "text", "text": json.dumps({k: os.environ.get(k) for k in ("GHOSTAFF_GATE", "PATH")})}]}
    print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": r}), flush=True)
`;

let box = '';
beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'harness-mcp-'));
  writeFileSync(join(box, 'server.py'), SERVER);
});
afterEach(() => rmSync(box, { recursive: true, force: true }));

it('starts a stdio server with the environment its config gives, over the default one', async () => {
  const gate = { ...browserServer(box, 'http://127.0.0.1:1', 'http://127.0.0.1:2/gate'), command: 'python3', args: [join(box, 'server.py')] };
  const config = join(box, 'mcp.json');
  writeFileSync(config, JSON.stringify({ mcpServers: { navegador: gate } }));
  const tools = await mcpTools(config, ['mcp__navegador'], box, (_, e) => {
    throw e;
  });
  const said = JSON.parse((await tools.run('mcp__navegador__env', {}, undefined as never)).content as string);
  await tools.close();
  expect(said.GHOSTAFF_GATE).toBe('http://127.0.0.1:2/gate');
  expect(said.PATH).toBeTruthy();
});
