// When a task gets its own agent and when it is a skill of one that exists: the granularity rule of
// docs/plans/ongoing/agent-sheet.md, rewritten 2026-12-17 by agents-under-agents.md, decision 7. Written once
// here; Dirección's monthly look at the team (teamReview.ts), the builder (agentDrafts.ts) and the main agent's
// settings_create_agent all read it, so a change to the rule reaches every one of them.

/** The rule, as the agents read it. */
export const AGENT_OR_SKILL =
  'Un encargo nuevo es una habilidad o una tarea programada de un agente que ya existe, salvo que (a) lea texto de desconocidos (correo, comentarios, la web) y el otro guarde datos privados o actúe fuera, ' +
  '(b) responda de otro resultado, casi siempre ante otra persona, o (c) su oficio e instrucciones estorben al otro. ' +
  'Un horario distinto no es motivo: un agente tiene varias tareas programadas. ' +
  'Un agente separado por (a) o (c) va a cargo del agente al que sirve, como su ayudante, para que la gente vea uno solo. ' +
  'Junta dos cuando leen lo mismo para las mismas personas, o cuando nadie sabe decir en una frase a cuál pedirle qué.';
