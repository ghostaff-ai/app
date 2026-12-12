import type { Decision, Department } from '@ghostaff/shared';

// What an agent is doing, beside its name on Equipo's cards and on its page (team-board.md, decision 3):
// one tag, the most pressing first. Only «Te espera» takes the signal colour. Something unread is a dot
// on the card, not a tag (empresa-equipo-decision.md, decision 12).

export type AgentTag = { kind: 'waiting'; count: number } | { kind: 'working' } | null;

export function agentTag({ waiting, working }: { waiting: number; working: boolean }): AgentTag {
  if (waiting > 0) return { kind: 'waiting', count: waiting };
  if (working) return { kind: 'working' };
  return null;
}

export function tagLabel(tag: NonNullable<AgentTag>): string {
  switch (tag.kind) {
    case 'waiting':
      return tag.count === 1 ? 'Te espera' : `Te espera · ${tag.count}`;
    case 'working':
      return 'Trabajando…';
  }
}

/** The open decisions of each agent, by agent id: those an agent row asked and nobody has answered. */
export function waitingByAgent(decisions: readonly Decision[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of decisions) {
    if (d.answer || !d.agent) continue;
    out[d.agent.id] = (out[d.agent.id] ?? 0) + 1;
  }
  return out;
}

/** The light each department's ghosts stand in, as red, green, blue: violet, blue, pink; teal for any other. */
const LIGHTS: Partial<Record<Department, readonly [number, number, number]>> = {
  direccion: [150, 110, 255],
  finanzas: [80, 130, 255],
  marketing: [240, 90, 170],
};

export function departmentLight(d: Department): readonly [number, number, number] {
  return LIGHTS[d] ?? [70, 200, 180];
}
