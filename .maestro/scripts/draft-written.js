// The main agent writing the draft in create-company.yaml (agent-builder.md). No engine runs in
// e2e, so this does what agent_draft_update and a finished reply leave behind: the company COMPANY's
// open draft gets the name NAME and instructions, and the main agent says so in the draft's
// conversation, with the local Supabase's service-role key. With TRIAL, it also keeps that text as
// the draft's trial, as POST /agent-drafts/:id/trial would after «Probar». The app has to show both live, through
// Realtime. Runs on the host, in Maestro's JavaScript.
const base = SUPABASE_URL || 'http://127.0.0.1:54321';
const headers = { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY, 'Content-Type': 'application/json' };
const get = function (path) {
  const res = http.get(base + '/rest/v1/' + path, { headers: headers });
  if (res.status !== 200) throw new Error('GET ' + path + ': ' + res.status + ' ' + res.body);
  return json(res.body);
};
const patch = function (path, body) {
  const res = http.request(base + '/rest/v1/' + path, { method: 'PATCH', headers: headers, body: JSON.stringify(body) });
  if (res.status !== 204) throw new Error('PATCH ' + path + ': ' + res.status + ' ' + res.body);
};

const orgs = get('organizations?select=id&name=eq.' + encodeURIComponent(COMPANY));
if (orgs.length !== 1) throw new Error('Expected one company ' + COMPANY + ', got ' + JSON.stringify(orgs));
const org = orgs[0].id;
const drafts = get('agent_drafts?select=id,thread_id&status=eq.open&org_id=eq.' + org);
if (drafts.length !== 1) throw new Error('Expected one open draft in ' + COMPANY + ', got ' + JSON.stringify(drafts));
const draft = drafts[0];
const main = get('agents?select=id,name&is_main=eq.true&org_id=eq.' + org)[0];

patch('agent_drafts?id=eq.' + draft.id, {
  name: NAME,
  ghost: 'finanzas',
  department: 'finanzas',
  description: 'Lleva las facturas al día',
  task: 'Cada mañana recoges las facturas nuevas del correo y me dices qué falta por pagar.',
  trial: typeof TRIAL === 'string' && TRIAL ? { text: TRIAL, ran_at: new Date().toISOString() } : null,
  updated_at: new Date().toISOString(),
});

const now = new Date().toISOString();
const res = http.post(base + '/rest/v1/messages', {
  headers: headers,
  body: JSON.stringify({
    thread_id: draft.thread_id,
    org_id: org,
    author_kind: 'agent',
    author_agent: main.id,
    author_name: main.name,
    parts: [{ type: 'text', text: REPLY }],
    state: 'done',
    finished_at: now,
  }),
});
if (res.status !== 201) throw new Error('Could not write the reply: ' + res.status + ' ' + res.body);
patch('threads?id=eq.' + draft.thread_id, { last_message_at: now });
