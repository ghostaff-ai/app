// The plan plan.yaml opens: one milestone and three tasks in the company COMPANY,
// written straight into the local Supabase with its service-role key. No engine
// runs in e2e, so nothing can write the plan through it; the rows are the ones the
// engine's sync leaves from the record (supabase/migrations/20261218900000_plan.sql),
// and the app only reads them. The milestone is this month's, so it is on the
// strip whatever day the suite runs. Runs on the host, in Maestro's JavaScript.
const base = SUPABASE_URL || 'http://127.0.0.1:54321';
const headers = { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY, 'Content-Type': 'application/json' };
const get = function (path) {
  const res = http.get(base + '/rest/v1/' + path, { headers: headers });
  if (res.status !== 200) throw new Error('GET ' + path + ': ' + res.status + ' ' + res.body);
  return json(res.body);
};
const post = function (table, rows) {
  const res = http.post(base + '/rest/v1/' + table, { headers: headers, body: JSON.stringify(rows) });
  if (res.status !== 201) throw new Error('POST ' + table + ': ' + res.status + ' ' + res.body);
};

const orgs = get('organizations?select=id&name=eq.' + encodeURIComponent(COMPANY));
if (orgs.length !== 1) throw new Error('Expected one company ' + COMPANY + ', got ' + JSON.stringify(orgs));
const org = orgs[0].id;
const main = get('agents?select=id&is_main=eq.true&org_id=eq.' + org);
if (main.length !== 1) throw new Error('No main agent in ' + COMPANY);

const now = new Date();
const pad = function (n) { return (n < 10 ? '0' : '') + n; };
const month = now.getFullYear() + '-' + pad(now.getMonth() + 1);
const today = month + '-' + pad(now.getDate());
const task = function (id, title, state, over) {
  const row = {
    org_id: org, record_id: id, title: title, state: state, owner_kind: null, owner_name: null, agent_id: null,
    person_id: null, milestone: null, due: null, proposal: false, proposed_by: null, doubt: null, origin: null,
    created: today, done: state === 'done' ? today : null, agent_told_at: null, sha: 'e2e',
  };
  Object.keys(over || {}).forEach(function (k) { row[k] = over[k]; });
  return row;
};

post('plan_milestones', [{ org_id: org, record_id: 'e2e-lanzamiento', title: 'Lanzamiento E2E', month: month, due: null, note: null, sha: 'e2e' }]);
post('plan_tasks', [
  task('e2e-carta', 'Revisar la carta E2E', 'todo'),
  task('e2e-ficha', 'Preparar la ficha E2E', 'doing', { milestone: 'e2e-lanzamiento', owner_kind: 'agent', owner_name: 'direccion', agent_id: main[0].id }),
  task('e2e-dominio', 'Comprar el dominio E2E', 'done', { milestone: 'e2e-lanzamiento' }),
]);
