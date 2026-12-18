import {
  type AccountConnectResult,
  type Agent,
  type AiProvider,
  type AiUsageSummary,
  type CatalogueConnector,
  type Connection,
  CONNECTOR_AREAS,
  CONNECTORS,
  type LimitWindow,
  type MailProvider,
  type SpendUse,
  offeredConnectors,
} from '@ghostaff/shared';
import type { Share } from '@/lib/shares';
import { EngineError } from '@ghostaff/shared/services';

// What the connections screen says, in Spanish. One place, so the engine's
// refusal codes and the provider cards stay in step.

export interface ProviderCopy {
  /** Its row in Conexiones. */
  name: string;
  /** Under the name: where the data goes, in a few words. */
  short: string;
  title: string;
  /** Where the organisation's data goes with this option (invariant 2: say it plainly). */
  dataNote: string;
  /** Where to find a key, for the key providers. */
  keyHelp?: string;
  keyPlaceholder?: string;
  /** What the person risks with this option, said before they connect. */
  warning?: string;
  /** What this option cannot do yet. */
  limit?: string;
}

/** Long jobs run on Claude Code, on a subscription only, until our own harness does them (docs/plans/ongoing/own-harness.md). */
const KEYS_LIMIT = 'De momento solo para el chat: las tareas largas y los horarios necesitan una suscripción de Claude.';

export const PROVIDERS: Record<AiProvider, ProviderCopy> = {
  anthropic: {
    name: 'Claude con tu clave',
    short: 'Anthropic, en Estados Unidos',
    title: 'Claude, con tu clave de Anthropic',
    dataNote: 'Lo que hagan los agentes pasa por Anthropic, en Estados Unidos. La factura de la IA llega a tu nombre.',
    limit: KEYS_LIMIT,
    keyHelp: 'Créala en console.anthropic.com, en API Keys. Empieza por sk-ant-.',
    keyPlaceholder: 'sk-ant-…',
  },
  openai: {
    name: 'OpenAI con tu clave',
    short: 'OpenAI, en Estados Unidos',
    title: 'OpenAI, con tu clave',
    dataNote: 'Lo que hagan los agentes pasa por OpenAI, en Estados Unidos. La factura de la IA llega a tu nombre.',
    limit: KEYS_LIMIT,
    keyHelp: 'Créala en platform.openai.com, en API keys. Empieza por sk-.',
    keyPlaceholder: 'sk-…',
  },
  vertex: {
    name: 'Claude en tu Google Cloud',
    short: 'En Europa, dentro de tu proyecto',
    title: 'Claude en tu Google Cloud, en Europa',
    dataNote: 'Los datos se quedan en la región europea que elijas, dentro de tu propio proyecto. La factura la pasa Google.',
    limit: KEYS_LIMIT,
  },
  claude: {
    name: 'Claude con tu suscripción',
    short: 'Tu plan de Claude, en Estados Unidos',
    title: 'Claude · tu suscripción',
    dataNote:
      'Tus agentes usan tu plan de Claude (Pro, Max…) a través de Claude Code, el programa de Anthropic. Lo que hagan pasa por Anthropic, en Estados Unidos, y cuenta en los límites de tu plan.',
    warning:
      'Anthropic puede cortar sin aviso una suscripción usada así, y más si la usa un equipo entero o si juntas las de varias personas. Si pasa, tus agentes siguen con tu siguiente cuenta de IA; si no tienes otra, dejan de contestar hasta que conectes una.',
  },
};

/** The kinds of AI account, in the order Conexiones offers them to add: the one that keeps data in Europe first. */
export const AI_ORDER: readonly AiProvider[] = ['vertex', 'claude', 'anthropic', 'openai'];

/** An AI account's name: the one an owner gave it, else its kind's. */
export const aiAccountName = (c: Pick<Connection, 'label' | 'provider'>) => c.label ?? PROVIDERS[c.provider as AiProvider]?.name ?? c.provider;

/** The organisation's AI accounts in the owner's order, the one the agents use first at the top. */
const aiAccountsInOrder = (items: readonly Connection[]) => items.filter((i) => i.kind === 'ai').sort((a, b) => a.position - b.position);

/**
 * The account the agents use before this one, or null when it is first (or not
 * one of the list). A new account goes last, as a spare (multiple-ai-accounts.md):
 * its page names this one so nobody expects the new one to answer.
 */
export function aiAccountAhead(items: readonly Connection[], id: string): Connection | null {
  const ordered = aiAccountsInOrder(items).filter((c) => c.forAgents);
  if (!ordered.some((c) => c.id === id)) return null;
  const first = ordered[0];
  return first && first.id !== id ? first : null;
}

/** Every AI account's id, this one first and the rest as they were: what «Usar esta primero» saves. */
export function aiOrderWithFirst(items: readonly Connection[], id: string): string[] {
  const ids = aiAccountsInOrder(items).map((c) => c.id);
  return ids.includes(id) ? [id, ...ids.filter((x) => x !== id)] : ids;
}

/** Why an AI account is failing, in a few words. */
export function failingText(reason: Connection['statusReason']): string {
  switch (reason) {
    case 'limited':
      return 'Ha llegado a su límite';
    case 'refused':
      return 'El proveedor no la acepta: mira si sigue conectada y con saldo';
    default:
      return 'Falló la última vez';
  }
}

const nf = (digits: number) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** Tokens as a person reads them: «850», «12 mil», «1,2 M». */
export function tokensLabel(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 1_000_000) return `${nf(0).format(Math.round(n / 1000))} mil`;
  return `${nf(1).format(n / 1_000_000)} M`;
}

/** Dollars with their cents, for the month's spending: «18,40 $», «<0,01 $». */
export function usdLabel(usd: number): string {
  if (usd > 0 && usd < 0.01) return '<0,01 $';
  return `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(usd)} $`;
}

/**
 * The month's use per agent with its name, the most first. What no agent did, and what an agent no longer
 * in the list did, go together under «Sin agente».
 */
export function agentShares(byAgent: SpendUse['byAgent'], agents: readonly Pick<Agent, 'id' | 'name'>[]): Share[] {
  const rows = new Map<string, Share>();
  for (const a of byAgent) {
    const agent = agents.find((x) => x.id === a.agentId);
    const key = agent?.id ?? 'none';
    const row = rows.get(key) ?? { key, name: agent?.name ?? 'Sin agente', value: 0 };
    rows.set(key, { ...row, value: row.value + a.value });
  }
  return [...rows.values()].sort((a, b) => b.value - a.value);
}

/**
 * Every AI account with its part of the use, the most first, an unused one at zero: a subscription
 * says how much of its week is gone, a key what it cost (at list price) `when` («este mes», «en total»).
 */
export function accountShares(byAccount: SpendUse['byAccount'], accounts: readonly Connection[], when = 'este mes', now = new Date()): Share[] {
  return accounts
    .map((a) => {
      const use = byAccount.find((x) => x.connectionId === a.id);
      const week = a.limits.sevenDay;
      const p = week && !renewed(week, now) ? percent(week) : null;
      const detail =
        a.provider === 'claude'
          ? week?.status === 'rejected' && !renewed(week, now)
            ? 'Semana agotada'
            : p === null
              ? 'Suscripción'
              : `${p} % de la semana`
          : `${usdLabel(use?.costUsd ?? 0)} ${when}`;
      return { key: a.id, name: aiAccountName(a), value: use?.value ?? 0, detail };
    })
    .sort((a, b) => b.value - a.value);
}

/** What Empresa › Herramientas shows of one outside account: the account itself, the service it is on, and its page. */
export interface ToolRow {
  id: string;
  connector: string;
  /** The logo to draw (ConnectorLogo): a mailbox's provider when it has one, else the connector. */
  logo: string;
  /** The account itself (its email, or what it shows to recognise it), else the service's name. */
  title: string;
  /** The service, when the title is the account. */
  subtitle: string | null;
  /** The service's name, which orders the list. */
  service: string;
  failing: boolean;
  href: string;
}

/** A mailbox's service by its provider: «Gmail», «iCloud»; any other server is «Correo». */
export const MAIL_SERVICE: Partial<Record<MailProvider, { name: string; logo: string }>> = {
  gmail: { name: 'Gmail', logo: 'mail-gmail' },
  workspace: { name: 'Google Workspace', logo: 'mail-gmail' },
  icloud: { name: 'iCloud', logo: 'mail-icloud' },
  yahoo: { name: 'Yahoo', logo: 'correo' },
};

/** A mailbox's service and logo (Empresa's row and its own page). */
export function mailService(provider: MailProvider | undefined): { name: string; logo: string } {
  return (provider && MAIL_SERVICE[provider]) || { name: 'Correo', logo: 'correo' };
}

/**
 * The organisation's outside accounts as Empresa's rows: each one by itself (two mailboxes are two rows, each
 * with its address), ordered by service, then by account; without the AI accounts or the ones the catalogue
 * doesn't know.
 */
export function toolRows(items: readonly Connection[]): ToolRow[] {
  return items
    .filter((i) => i.kind === 'account')
    .flatMap((i): ToolRow[] => {
      const connector = (CONNECTORS as readonly CatalogueConnector[]).find((x) => x.id === i.provider);
      if (!connector) return [];
      const mail = connector.id === 'correo' ? mailService(i.settings.provider) : null;
      const service = mail?.name ?? connector.name;
      const account = i.hint.trim();
      return [
        {
          id: i.id,
          connector: connector.id,
          logo: mail?.logo ?? connector.id,
          title: account || service,
          subtitle: account && account !== service ? service : null,
          service,
          failing: i.status === 'failing',
          href: mail ? `/empresa/conexiones/correo?id=${encodeURIComponent(i.id)}` : `/empresa/conexiones/${connector.id}`,
        },
      ];
    })
    .sort((a, b) => a.service.localeCompare(b.service, 'es') || a.title.localeCompare(b.title, 'es'));
}

/** An estimated cost: «~0,40 $», «~18 $». */
export function costLabel(usd: number): string {
  if (usd > 0 && usd < 0.01) return '<0,01 $';
  return `~${usd < 10 ? new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd) : nf(0).format(usd)} $`;
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/**
 * Whether a limit window has started again since Claude Code last reported it: what it said then (its use, its
 * limit reached) is no longer how it stands.
 */
export const renewed = (w: LimitWindow, now = new Date()) => !!w.resetsAt && new Date(w.resetsAt).getTime() <= now.getTime();

const dayAndTime = (at: Date, now: Date) =>
  `${at.toDateString() === now.toDateString() ? 'hoy' : `el ${WEEKDAYS[at.getDay()]}`} a las ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;

/**
 * When a limit window starts again: «Se renueva en 3 h», «… en 40 min», «… el jueves a las 6:00»; once that has
 * passed, when it did: «Se renovó el domingo a las 8:00».
 */
export function resetText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.round((at.getTime() - now.getTime()) / 60_000);
  if (at.getTime() <= now.getTime()) return `Se renovó ${dayAndTime(at, now)}`;
  if (minutes < 60) return `Se renueva en ${Math.max(1, minutes)} min`;
  if (minutes < 12 * 60) return `Se renueva en ${Math.round(minutes / 60)} h`;
  return `Se renueva ${dayAndTime(at, now)}`;
}

/** A limit window's use as a whole percentage, or null when Claude Code did not say. */
export const percent = (w: LimitWindow | undefined) => (w?.utilization == null ? null : Math.min(100, Math.round(w.utilization * 100)));

/** One window in a line: «Semana 62 %», «5 h · límite alcanzado»; nothing once it renewed. */
function windowLine(name: string, w: LimitWindow | undefined, now: Date): string | null {
  if (!w || renewed(w, now)) return null;
  if (w.status === 'rejected') return `${name}: límite alcanzado`;
  const p = percent(w);
  return p === null ? null : `${name} ${p} %`;
}

/**
 * What an AI account's row says under its name: why it is failing, else its
 * usage. A subscription shows its limits; a key or Google Cloud its tokens and
 * estimated cost in the last 30 days.
 */
export function aiUsageLine(c: Connection, usage: AiUsageSummary | null, now = new Date()): string {
  if (!c.forAgents) return 'Tus agentes no la usan';
  if (c.status === 'failing') return failingText(c.statusReason);
  if (c.provider === 'claude') {
    const limits = [windowLine('Semana', c.limits.sevenDay, now), windowLine('5 h', c.limits.fiveHour, now)].filter(Boolean);
    if (limits.length) return limits.join(' · ');
  }
  if (!usage || usage.uses === 0) return 'Sin usar en los últimos 30 días';
  const parts = [`${usage.uses} ${usage.uses === 1 ? 'uso' : 'usos'}`, `${tokensLabel(usage.tokens)} tokens`];
  if (usage.costUsd !== null && c.provider !== 'claude') parts.push(costLabel(usage.costUsd));
  return `30 días: ${parts.join(' · ')}`;
}

/**
 * The AI accounts the engine runs agents on today (apps/engine/src/chatStore.ts,
 * orderAccounts).
 */
export const RUNS_AGENTS: readonly AiProvider[] = ['vertex', 'claude', 'anthropic', 'openai'];

const runsAgents = (i: Connection) => i.kind === 'ai' && (RUNS_AGENTS as readonly string[]).includes(i.provider);

/** Whether the organisation has an AI account its agents can run on. */
export const canRunAgents = (items: readonly Connection[]) => items.some((i) => runsAgents(i) && i.forAgents);

/**
 * Whether it has connected one at all, switched off for its agents or not: what lets an owner past «Conecta tu
 * IA». Switching off the only one must not shut them out of Conexiones, where it is switched back on.
 */
export const hasAiAccount = (items: readonly Connection[]) => items.some(runsAgents);

export const REGION_NAMES: Record<string, string> = {
  'europe-west1': 'Bélgica (europe-west1)',
  'europe-west4': 'Países Bajos (europe-west4)',
};

export function connectErrorMessage(e: unknown, provider: AiProvider): string {
  const code = e instanceof EngineError ? e.code : 'failed';
  switch (code) {
    case 'invalid_key':
      return 'El proveedor no acepta esa clave. Revisa que la hayas copiado entera.';
    case 'bad_key_format':
      return provider === 'anthropic'
        ? 'Eso no parece una clave de Anthropic: empiezan por sk-ant-.'
        : 'Eso no parece una clave de OpenAI: empiezan por sk-.';
    case 'no_access':
      return provider === 'vertex'
        ? 'Aún no tenemos acceso a ese proyecto. Revisa el permiso de los pasos de arriba; a veces tarda un par de minutos en valer.'
        : 'La clave es válida, pero no tiene permiso para usar los modelos.';
    case 'bad_project':
      return 'Eso no parece el ID de un proyecto de Google Cloud (por ejemplo, mi-empresa-ia).';
    case 'bad_region':
      return 'Elige una de las regiones europeas.';
    case 'provider_unavailable':
      return 'No hemos podido comprobarla con el proveedor. Inténtalo en un momento.';
    case 'not_owner':
      return 'Solo quien es propietario de la empresa puede cambiar las conexiones.';
    case 'unauthorized':
      return 'Tu sesión ha caducado. Sal y vuelve a entrar.';
    case 'not_configured':
    case 'unreachable':
      return 'No hemos podido hablar con Ghostaff. Revisa tu conexión e inténtalo de nuevo.';
    default:
      return 'Algo ha fallado. Inténtalo de nuevo.';
  }
}

// Outside accounts, connected by signing in there (docs/plans/ongoing/connectors.md).
// Their titles and what they reach live in the catalogue (@ghostaff/shared, CONNECTORS).

/** What the screen says when the person comes back from the provider's sign-in. */
export function accountResultMessage(result: AccountConnectResult | string | null): { text: string; ok: boolean } {
  switch (result) {
    case 'ok':
      return { text: 'Conectada. Ya puedes pedírselo a tus agentes en el chat.', ok: true };
    case 'denied':
      return { text: 'No has dado permiso, así que no hemos conectado nada.', ok: false };
    case 'missing_scopes':
      return { text: 'Hace falta marcar al menos el calendario o las hojas de cálculo en la pantalla de permisos. Vuelve a intentarlo.', ok: false };
    case 'expired':
      return { text: 'Ha pasado demasiado tiempo. Vuelve a intentarlo.', ok: false };
    default:
      return { text: 'No hemos podido conectarla. Vuelve a intentarlo.', ok: false };
  }
}

export function accountErrorMessage(e: unknown): string {
  switch (accountErrorCode(e)) {
    case 'provider_not_configured':
      return 'Esta conexión todavía no está disponible.';
    case 'provider_unavailable':
      return 'Ahora mismo no podemos conectar con ese servicio. Inténtalo más tarde; si sigue, avísanos.';
    case 'not_yours':
    case 'not_found':
      return 'Esa conexión la empezó otra persona o ya terminó. Pulsa Conectar para empezar de nuevo.';
    case 'not_owner':
      return 'Solo quien es propietario de la empresa puede cambiar las conexiones.';
    case 'unauthorized':
      return 'Tu sesión ha caducado. Sal y vuelve a entrar.';
    case 'not_configured':
    case 'unreachable':
      return 'No hemos podido hablar con Ghostaff. Revisa tu conexión e inténtalo de nuevo.';
    case 'popup_blocked':
      return 'Tu navegador ha bloqueado la ventana para entrar. Permite las ventanas emergentes de esta web y vuelve a tocar Conectar.';
    default:
      return 'Algo ha fallado. Inténtalo de nuevo.';
  }
}

/** The engine's refusal code of an error, or what the browser said; `failed` for anything else. */
export function accountErrorCode(e: unknown): string {
  if (e instanceof EngineError) return e.code;
  // expo-web-browser on the web, when the browser refuses the sign-in window.
  if ((e as { code?: unknown } | null)?.code === 'ERR_WEB_BROWSER_BLOCKED') return 'popup_blocked';
  return 'failed';
}

/** What the Claude subscription card says when its sign-in is refused or fails. */
export function claudeSignInMessage(code: string): string {
  switch (code) {
    case 'bad_code':
      return 'Anthropic no ha aceptado ese código. Pulsa Conectar y vuelve a empezar; copia el código entero.';
    case 'timeout':
      return 'Ha pasado demasiado tiempo. Pulsa Conectar y vuelve a empezar.';
    case 'expired':
      return 'El inicio de sesión de Claude ha caducado. Pulsa Conectar con Claude y vuelve a empezar.';
    case 'claude_unavailable':
      return 'Ahora mismo no podemos abrir el inicio de sesión de Claude. Inténtalo en un momento.';
    case 'not_owner':
      return 'Solo quien es propietario de la empresa puede cambiar las conexiones.';
    case 'unauthorized':
      return 'Tu sesión ha caducado. Sal y vuelve a entrar.';
    case 'not_configured':
    case 'unreachable':
      return 'Se ha cortado la conexión con Ghostaff. Revisa tu conexión y vuelve a empezar.';
    default:
      return 'Algo ha fallado. Inténtalo de nuevo.';
  }
}

/** Lowercase, without accents, so «busqueda» finds «búsqueda». */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface ConnectorSection {
  title: string;
  connectors: CatalogueConnector[];
}

/**
 * The account cards of Conexiones, in sections: the ones already connected
 * first, then each area of the catalogue. A search keeps only the cards whose
 * name, title or reach has every word typed. A preview connector (a bank) shows
 * only when the organisation lists it in `previews`.
 */
export function connectorSections(connected: ReadonlySet<string>, search = '', previews: readonly string[] = []): ConnectorSection[] {
  const words = fold(search).split(/\s+/).filter(Boolean);
  const matches = (c: CatalogueConnector) => {
    const text = fold(`${c.name} ${c.title} ${c.reach} ${c.area}`);
    return words.every((w) => text.includes(w));
  };
  const all = offeredConnectors(previews).filter(matches);
  const sections: ConnectorSection[] = [{ title: 'Conectadas', connectors: all.filter((c) => connected.has(c.id)) }];
  for (const area of CONNECTOR_AREAS) {
    sections.push({ title: area, connectors: all.filter((c) => c.area === area && !connected.has(c.id)) });
  }
  return sections.filter((s) => s.connectors.length > 0);
}

/**
 * What a connector is for, in a few words, under its name in a list: its
 * title without the name, «Google: tus reseñas» → «Tus reseñas».
 */
export function connectorWhat(c: Pick<CatalogueConnector, 'title'>): string {
  const i = c.title.indexOf(': ');
  const what = i < 0 ? c.title : c.title.slice(i + 2);
  return what.charAt(0).toUpperCase() + what.slice(1);
}
