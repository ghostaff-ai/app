// `ghostaff-gate` for the agent's browser (the image's /usr/local/bin/ghostaff-gate runs this): sits between Claude
// Code and `playwright-mcp` and passes MCP JSON-RPC through line by line. Before a `tools/call` reaches Playwright
// it asks the runner's desk (GHOSTAFF_GATE, handoffDesk.ts) on 127.0.0.1 whether the person has the tab; if so,
// or if the desk cannot be reached (fails closed), the gate answers the call itself and Playwright never sees it.
// It holds no state about hand-offs: that lives in root. Plain node, no tsx.
//
//   ghostaff-gate <cmd> <args…>  →  node /opt/runner/apps/runner/src/browserGate.mjs <cmd> <args…>
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const REFUSAL = 'La persona tiene el navegador. Espera a que termine.';

/** Whether a line from Claude Code is a tool call (the only thing the gate holds), and its id. */
export function gateDecision(line) {
  try {
    const m = JSON.parse(line);
    return { call: m?.method === 'tools/call', id: m?.id };
  } catch {
    return { call: false, id: undefined };
  }
}

/** The request id a `notifications/cancelled` line is about, else undefined. */
function cancelledId(line) {
  try {
    const m = JSON.parse(line);
    return m?.method === 'notifications/cancelled' ? m.params?.requestId : undefined;
  } catch {
    return undefined;
  }
}

const refusal = (id) => ({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: REFUSAL }], isError: true } });

/** Ask the desk; `{ ticket }` when the call may go, null when it may not or the desk cannot be asked. */
async function ask(path, body) {
  const base = process.env.GHOSTAFF_GATE;
  if (!base || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(base)) return null;
  const res = await fetch(`${base}${path}`, { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
  if (!res?.ok) return null;
  return res.json().catch(() => null);
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
  const out = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
  /** id of a call in flight → its ticket, closed when the child answers that id. */
  const tickets = new Map();
  const key = (id) => JSON.stringify(id);

  child.on('error', (e) => {
    process.stderr.write(`ghostaff-gate: ${e.message}\n`);
    process.exit(1);
  });

  createInterface({ input: child.stdout }).on('line', (line) => {
    process.stdout.write(`${line}\n`);
    try {
      const m = JSON.parse(line);
      if (m?.id !== undefined && m.method === undefined && tickets.has(key(m.id))) {
        const ticket = tickets.get(key(m.id));
        tickets.delete(key(m.id));
        void ask('/end', { ticket });
      }
    } catch {}
  });

  // Lines are handled in order, so a call's `begin` is settled before the next line is forwarded.
  let chain = Promise.resolve();
  createInterface({ input: process.stdin })
    .on('line', (line) => {
      chain = chain.then(async () => {
        const { call, id } = gateDecision(line);
        const cancelled = cancelledId(line);
        if (cancelled !== undefined && tickets.has(key(cancelled))) {
          // A cancelled request gets no answer from the child, so its ticket would never close.
          const ticket = tickets.get(key(cancelled));
          tickets.delete(key(cancelled));
          void ask('/end', { ticket });
        }
        if (!call) return void child.stdin.write(`${line}\n`);
        const begun = await ask('/begin', {});
        if (!begun?.ticket) return void (id !== undefined && out(refusal(id)));
        if (id === undefined) return void ask('/end', { ticket: begun.ticket });
        tickets.set(key(id), begun.ticket);
        child.stdin.write(`${line}\n`);
      });
    })
    .on('close', () => chain.then(() => child.stdin.end()));

  child.on('close', async (code, signal) => {
    await Promise.all([...tickets.values()].map((ticket) => ask('/end', { ticket })));
    if (signal) process.kill(process.pid, signal);
    process.exitCode = code ?? 1;
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
