import { AGENT_JOBS, type AgentAppearance, type AgentGhost, type Department, DEPARTMENT_NAMES } from '@ghostaff/shared';
import type { ImageSourcePropType } from 'react-native';

// The ghosts an organisation's agents are drawn as: the ones Álvaro designed
// (Tripo models, made in the design pipeline on branch spike/ghost-3d), each
// with the job and department it was drawn for (ghostaff-producto.md, «El
// equipo de partida»). An organisation's agents are rows in `agents`. `happy` is the same
// picture with smiling eyes, made from it by scripts/ghost-happy.mjs.

export type GhostId = AgentGhost;

export const GHOSTS: Record<GhostId, { label: string; job: string; department: Department; picture: ImageSourcePropType; happy: ImageSourcePropType; model: number }> = {
  base: { department: 'direccion', ...AGENT_JOBS.base, picture: require('../../assets/ghosts/base.png'), happy: require('../../assets/ghosts/base-happy.png'), model: require('../../assets/ghosts/base.glb') },
  secretaria: { department: 'direccion', ...AGENT_JOBS.secretaria, picture: require('../../assets/ghosts/secretaria.png'), happy: require('../../assets/ghosts/secretaria-happy.png'), model: require('../../assets/ghosts/secretaria.glb') },
  incorporacion: { department: 'direccion', ...AGENT_JOBS.incorporacion, picture: require('../../assets/ghosts/incorporacion.png'), happy: require('../../assets/ghosts/incorporacion-happy.png'), model: require('../../assets/ghosts/incorporacion.glb') },
  finanzas: { department: 'finanzas', ...AGENT_JOBS.finanzas, picture: require('../../assets/ghosts/finanzas.png'), happy: require('../../assets/ghosts/finanzas-happy.png'), model: require('../../assets/ghosts/finanzas.glb') },
  redes: { department: 'marketing', ...AGENT_JOBS.redes, picture: require('../../assets/ghosts/redes.png'), happy: require('../../assets/ghosts/redes-happy.png'), model: require('../../assets/ghosts/redes.glb') },
  productor: { department: 'marketing', ...AGENT_JOBS.productor, picture: require('../../assets/ghosts/productor.png'), happy: require('../../assets/ghosts/productor-happy.png'), model: require('../../assets/ghosts/productor.glb') },
};

export const isGhostId = (id: string): id is GhostId => id in GHOSTS;

/** How an agent is drawn: its ghost, dressed when `appearance` says so (components/ghost/AgentFace.tsx). */
export type GhostLook = { ghost: GhostId; appearance: AgentAppearance | null };

/** An agent's look from its row: an unknown ghost is the plain one, no appearance its own ghost. */
export const lookOf = (agent: { ghost: string; appearance?: AgentAppearance | null }): GhostLook => ({
  ghost: isGhostId(agent.ghost) ? agent.ghost : 'base',
  appearance: agent.appearance ?? null,
});

/** The ghosts in the order the new-agent screen offers them: the team's five, then the plain one. */
export const GHOST_ORDER: GhostId[] = ['secretaria', 'incorporacion', 'finanzas', 'redes', 'productor', 'base'];

export { DEPARTMENT_NAMES } from '@ghostaff/shared';

/**
 * What an agent is, said under its name: its department. Never its ghost's
 * label, which is only how it looks (the main agent, «Dirección», is drawn as
 * Secretaría's ghost). Null when the name already says it.
 */
export function departmentUnlessNamed(agent: { name: string; department: Department }): string | null {
  const department = DEPARTMENT_NAMES[agent.department];
  return agent.name.trim().toLowerCase() === department.toLowerCase() ? null : department;
}

/**
 * The line under an agent's name in its chat's header: its department; when the name says it, a
 * hint that the name opens its sheet.
 */
export function agentSubtitle(agent: { name: string; department: Department }, desktop = false): string | null {
  return departmentUnlessNamed(agent) ?? (desktop ? 'Haz clic para ver su ficha' : 'Toca para ver su ficha');
}

/** Departments every team shows, even empty (a vacancy); the others only once they have someone. */
export const CORE_DEPARTMENTS: readonly Department[] = ['direccion', 'finanzas', 'marketing'];

// Decisions say which agent opened them (`propone`). Órdago's agents have their
// own names; each is drawn as the ghost of the job it does, any other as the
// plain ghost.
const BY_AGENT: Record<string, GhostId> = {
  secretaria: 'secretaria',
  correo: 'secretaria',
  direccion: 'secretaria',
  incorporacion: 'incorporacion',
  finanzas: 'finanzas',
  redes: 'redes',
  organico: 'redes',
  seo: 'redes',
  productor: 'productor',
};

export function ghostFor(agent: string): GhostId {
  return BY_AGENT[agent.trim().toLowerCase()] ?? 'base';
}

/** The name a decision's agent goes by in the app: its ghost's job, or its own name for an agent of another kind. */
export function agentLabel(agent: string): string {
  const g = ghostFor(agent);
  if (g !== 'base') return GHOSTS[g].label;
  const a = agent.trim();
  return a.charAt(0).toUpperCase() + a.slice(1);
}

/** Who asks a decision, as the app shows them: the agent row it points at (dressed as it is), else what `propone` says. */
export function askerOf(d: { proposedBy: string; agent: { name: string; ghost: string; appearance?: AgentAppearance | null } | null }): { name: string } & GhostLook {
  if (d.agent) return { name: d.agent.name, ...lookOf(d.agent) };
  return { name: agentLabel(d.proposedBy), ghost: ghostFor(d.proposedBy), appearance: null };
}
