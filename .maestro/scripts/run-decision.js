// A decision a work run leaves in the main agent's chat (docs/decisions/decision-in-chat.md), for
// decision-in-chat.yaml. No engine runs in e2e, so this writes what the engine leaves once the run's decisions are
// synced (apps/engine/src/jobsStore.ts, postToAgentChat then attachDecisions): a decision with options and no origin message, and an agent
// message that carries it as a `decision` part. With CHECK set, it instead throws unless that decision was answered
// in the person's words CHECK. Straight into the local Supabase of the company COMPANY, with its service-role key.
// Runs on the host, in Maestro's JavaScript.
const base = SUPABASE_URL || 'http://127.0.0.1:54321';
const headers = { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY, 'Content-Type': 'application/json', Prefer: 'return=representation' };
const one = function (path, what) {
  const res = http.get(base + '/rest/v1/' + path, { headers: headers });
  const rows = res.status === 200 ? json(res.body) : null;
  if (!rows || rows.length !== 1) throw new Error('Expected one ' + what + ': ' + res.status + ' ' + res.body);
  return rows[0];
};
const post = function (path, body) {
  const res = http.post(base + '/rest/v1/' + path, { headers: headers, body: JSON.stringify(body) });
  if (res.status !== 201) throw new Error('POST ' + path + ': ' + res.status + ' ' + res.body);
  return json(res.body)[0];
};

const org = one('organizations?select=id&name=eq.' + encodeURIComponent(COMPANY), 'company ' + COMPANY).id;
const recordId = 'e2e-chat-' + RUN;

if (typeof CHECK !== 'undefined' && CHECK) {
  const d = one('decisions?select=answer,answer_note,answer_source&org_id=eq.' + org + '&record_id=eq.' + recordId, 'decision ' + recordId);
  if (d.answer !== 'nota' || d.answer_note !== CHECK || d.answer_source !== 'app') throw new Error('Not answered in her words: ' + JSON.stringify(d));
  // Her words are the answer, and once in the chat as her message.
  const res = http.get(base + '/rest/v1/messages?select=id&author_kind=eq.person&org_id=eq.' + org + '&parts=cs.' + encodeURIComponent(JSON.stringify([{ text: CHECK }])), { headers: headers });
  if (res.status !== 200 || json(res.body).length !== 1) throw new Error('Her answer is not in the chat once as her message: ' + res.body);
} else {
  const agent = one('agents?select=id,name,slug&is_main=eq.true&org_id=eq.' + org, 'main agent');
  const decision = post('decisions', {
    org_id: org,
    record_id: recordId,
    source_path: 'por-decidir/' + recordId + '.yaml',
    area: 'marketing',
    kind: 'publicar',
    question: QUESTION,
    context: 'Está montado desde ayer.',
    proposed_by: agent.slug,
    agent_id: agent.id,
    created_on: new Date().toISOString().slice(0, 10),
    options: [
      { id: 'jueves', text: 'El jueves', if: 'Sale a las 19:00.' },
      { id: 'lunes', text: 'El lunes', if: 'Espera a la semana que viene.' },
    ],
    recommended_option: 'jueves',
  });
  // As the engine posts a run's word (post_to_agent_chat, which makes the chat if it has none), then adds the card.
  const posted = http.post(base + '/rest/v1/rpc/post_to_agent_chat', { headers: headers, body: JSON.stringify({ target_agent: agent.id, body: 'Te he dejado una decisión:' }) });
  if (posted.status !== 200) throw new Error('Could not post in the chat: ' + posted.status + ' ' + posted.body);
  const message = json(posted.body);
  const carded = http.request(base + '/rest/v1/messages?id=eq.' + message, {
    method: 'PATCH',
    headers: headers,
    body: JSON.stringify({ parts: [{ type: 'text', text: 'Te he dejado una decisión:' }, { type: 'decision', decisionId: decision.id, question: QUESTION }] }),
  });
  if (carded.status !== 200 && carded.status !== 204) throw new Error('Could not add the card: ' + carded.status + ' ' + carded.body);
}
