import { ACCOUNT_PROVIDERS, connectorFor, describeSchedule, describeWhen, type AccountProvider } from '@ghostaff/shared';
import type { Agent, AgentAccess, Routine } from '@ghostaff/shared';

// The words of an agent's sheet (app/(app)/agente/[id]/ajustes.tsx, agent-sheet.md): each line's value,
// so the sheet reads without opening anything.

const isProvider = (p: string): p is AccountProvider => (ACCOUNT_PROVIDERS as readonly string[]).includes(p);

/** «Cada día, 10:00 · 2 tareas programadas», or what it does when it has neither. */
export function whenLine(agent: Pick<Agent, 'schedule'>, routines: readonly Routine[]): string {
  const own = agent.schedule ? (describeSchedule(agent.schedule) ?? 'Con su propio horario') : null;
  const live = routines.filter((r) => !r.paused);
  const tasks = live.length === 0 ? null : live.length === 1 ? `${live[0]!.title}: ${describeWhen(live[0]!).toLowerCase()}` : `${live.length} tareas programadas`;
  return [own, tasks].filter(Boolean).join(' · ') || 'Solo cuando se lo piden';
}

/** «Gmail, Google Drive · 2 claves», or «Todas salvo bancos y brokers». */
export function toolsLine(agent: Pick<Agent, 'accounts' | 'secrets'>): string {
  const accounts =
    agent.accounts === null
      ? 'Todas salvo bancos y brokers'
      : agent.accounts.length === 0
        ? 'Ninguna cuenta'
        : agent.accounts.map((p) => (isProvider(p) ? connectorFor(p).name : p)).join(', ');
  const keys = new Set(Object.values(agent.secrets ?? {})).size;
  return keys ? `${accounts} · ${keys === 1 ? '1 clave' : `${keys} claves`}` : accounts;
}

/** «Ana y 2 personas más», «Solo quien es propietario», from what an owner reads. */
export function seenLine(access: readonly AgentAccess[]): string {
  const seeing = access.filter((p) => p.level !== 'none');
  const members = seeing.filter((p) => p.role !== 'owner');
  if (members.length === 0) return 'Solo quien es propietario';
  const names = members.map((p) => p.displayName);
  return names.length <= 2 ? `Propietarios, ${names.join(' y ')}` : `Propietarios, ${names[0]} y ${names.length - 1} personas más`;
}

export const RUNS: Record<Agent['runner'], string> = {
  chat: 'Contesta en su chat al momento',
  ghostaff: 'Trabaja a fondo en su propio ordenador, con su copia del registro',
  ordago_job: 'Trabaja en el sistema antiguo de Órdago, mientras se muda',
};
