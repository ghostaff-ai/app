// An episode of a programme, published as the engine does when an agent leaves one (escuchar.md; apps/engine/src/episodes.ts),
// for escuchar.yaml (FILE is relative to this script). No engine runs in e2e, so this does its two steps: the audio goes into the main agent's chat folder of the
// «voice-notes» bucket (ten minutes of silence, fixtures/silence.mp3), then publish_episode makes the programme with that episode.
// Straight into the local Supabase of the company COMPANY, with its service-role key. Sets output.programId for the flow's
// link. Runs on the host, in Maestro's JavaScript.
const base = SUPABASE_URL || 'http://127.0.0.1:54321';
const auth = { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY };
const headers = { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY, 'Content-Type': 'application/json' };
const one = function (path, what) {
  const res = http.get(base + '/rest/v1/' + path, { headers: headers });
  const rows = res.status === 200 ? json(res.body) : null;
  if (!rows || rows.length !== 1) throw new Error('Expected one ' + what + ': ' + res.status + ' ' + res.body);
  return rows[0];
};
const rpc = function (name, body) {
  const res = http.post(base + '/rest/v1/rpc/' + name, { headers: headers, body: JSON.stringify(body) });
  if (res.status !== 200) throw new Error(name + ': ' + res.status + ' ' + res.body);
  return json(res.body);
};

const org = one('organizations?select=id&name=eq.' + encodeURIComponent(COMPANY), 'company ' + COMPANY).id;
const agent = one('agents?select=id&is_main=eq.true&org_id=eq.' + org, 'main agent');
// The agent's chat, made if it has none, as a run's word is posted there.
const said = rpc('post_to_agent_chat', { target_agent: agent.id, body: 'Preparo el episodio de esta semana.' });
const thread = one('messages?select=thread_id&id=eq.' + said, 'message ' + said).thread_id;
// A name of its own, which no message has, as a run's episode takes its audios: whoever may see the episode hears it (can_hear_voice_note).
const file = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () {
  return Math.floor(Math.random() * 16).toString(16);
});
const path = org + '/' + thread + '/' + file + '.mp3';
const uploaded = http.post(base + '/storage/v1/object/voice-notes/' + path, {
  headers: auth,
  multipartForm: { file: { filePath: FILE, mediaType: 'audio/mpeg' } },
});
if (uploaded.status !== 200) throw new Error('Could not upload the audio: ' + uploaded.status + ' ' + uploaded.body);
const published = rpc('publish_episode', {
  target_agent: agent.id,
  program_name: PROGRAM,
  program_description: 'La semana, en dos voces.',
  episode_title: TITLE,
  episode_date: new Date().toISOString().slice(0, 10),
  episode_summary: 'Lo que pasó esta semana, en dos minutos.',
  episode_audios: [{ lang: 'es', path: path, mediaType: 'audio/mpeg', sections: [{ name: 'La mesa', topic: 'Menos torneos', startMs: 0 }, { name: 'El envite', topic: null, startMs: 300000 }] }],
});
output.programId = published.programId;
