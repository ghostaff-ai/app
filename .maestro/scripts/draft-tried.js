// «Probar» on the draft in create-company.yaml (agent-builder.md, slice 3). No engine runs in e2e, so this keeps
// TRIAL as the company COMPANY's open draft's trial, as POST /agent-drafts/:id/trial would, with the local
// Supabase's service-role key. The app has to open the card by itself, through Realtime. Runs on the host, in
// Maestro's JavaScript.
const base = SUPABASE_URL || 'http://127.0.0.1:54321';
const headers = { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY, 'Content-Type': 'application/json' };
const get = function (path) {
  const res = http.get(base + '/rest/v1/' + path, { headers: headers });
  if (res.status !== 200) throw new Error('GET ' + path + ': ' + res.status + ' ' + res.body);
  return json(res.body);
};

const orgs = get('organizations?select=id&name=eq.' + encodeURIComponent(COMPANY));
if (orgs.length !== 1) throw new Error('Expected one company ' + COMPANY + ', got ' + JSON.stringify(orgs));
const drafts = get('agent_drafts?select=id&status=eq.open&org_id=eq.' + orgs[0].id);
if (drafts.length !== 1) throw new Error('Expected one open draft in ' + COMPANY + ', got ' + JSON.stringify(drafts));

const now = new Date().toISOString();
const res = http.request(base + '/rest/v1/agent_drafts?id=eq.' + drafts[0].id, {
  method: 'PATCH',
  headers: headers,
  body: JSON.stringify({ trial: { text: TRIAL, ran_at: now }, updated_at: now }),
});
if (res.status !== 204) throw new Error('Could not write the trial: ' + res.status + ' ' + res.body);
