// What an agent can do outside Ghostaff, through an organisation's connected
// accounts (docs/plans/ongoing/connectors.md). One shape for every tool, whoever
// built it, so a connector can change how it works without agents noticing.
//
// A tool never sees which organisation it acts for, nor any token: the engine
// hands it a fresh access token for the organisation of the run, taken from the
// run and never from the model.

import { type ConnectorArea, CONNECTORS, grantedByDefault, type AccountProvider, type EditableField, type StepItem, type StepKind, type WayInPart } from '@ghostaff/shared';
import { log, nameOnly } from './log';

/** The JSON Schema of a tool's input, as the model sees it. */
export interface ToolInputSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
}

export interface ToolContext {
  accessToken: string;
  fetch: typeof fetch;
  /** For a URL the model gave: reaches public addresses only (publicFetch.ts). Defaults to that real one. */
  fetchPublic?: typeof fetch;
}

export interface Tool {
  name: string;
  /** For the model: what it does and when to use it. */
  description: string;
  input_schema: ToolInputSchema;
  provider: AccountProvider;
  /** The provider scope the tool needs; it is offered only when the account granted it. Empty for a tool the account lists itself (an MCP server's). */
  scope: string;
  /** Creates or changes something outside Ghostaff. */
  writes: boolean;
  /** The line the person sees while it runs, in Spanish («Mirando tu calendario»). */
  step: string;
  /** What the step is about, for the app's icon; by default, what its account's area says (stepKindOf). */
  kind?: StepKind;
  /** For a tool that writes: what the approval card says it will do («Publicar en Instagram»). */
  action?: string;
  /** For a tool that writes: the text fields a person may change before approving it («Editar»). */
  editable?: EditableSpec[];
  /** Returns what the model reads back. Throws ToolError for a failure the model should hear about. */
  run(ctx: ToolContext, input: Record<string, unknown>): Promise<string>;
}

/**
 * A text field of a writing tool's input that a person may change before
 * approving (docs/plans/ongoing/model-routing.md, decision 9). `max` is the
 * tool's own limit, or less for one too long to edit in a card.
 */
export type EditableSpec = Omit<EditableField, 'value'>;

/** A failure the model is told, in words it can pass on. */
export class ToolError extends Error {}

/** What the model reads back from a tool: never longer than this. */
export const TOOL_OUTPUT_LIMIT = 12_000;

export function clip(text: string): string {
  return text.length <= TOOL_OUTPUT_LIMIT ? text : `${text.slice(0, TOOL_OUTPUT_LIMIT)}\n…(recortado)`;
}

/** A tool as the Messages API takes it. */
export interface ToolSpec {
  name: string;
  description: string;
  input_schema: ToolInputSchema;
}

export interface ToolOutcome {
  content: string;
  isError: boolean;
  /** A card the tool puts under the agent's reply (waysIn.ts: Dirección's proposal of a way in). */
  card?: WayInPart;
  /** A file for the run that called it: the runner writes it where the agent can read it (runTools.ts). */
  file?: RunFile;
}

export interface RunFile {
  name: string;
  bytes: Uint8Array;
}

/** The tools one organisation's agents may use in a run. */
export interface AgentTools {
  specs: ToolSpec[];
  /** For the system prompt: one line per connected account, in Spanish. */
  accounts: string[];
  /** The step to show while `name` runs: its line and its kind, for the app's icon (steps.ts). */
  stepFor(name: string): StepItem;
  /**
   * Whether `name` creates or changes something outside Ghostaff (unknown tools count as writing).
   * `input`, when given, is the call's: a tool whose input decides it (a guided access's request: GET reads) looks at it.
   */
  writes(name: string, input?: unknown): boolean;
  /** What the approval card says a writing tool will do. */
  actionFor(name: string): string;
  /** The text fields of a writing tool a person may change before approving it; none when absent. */
  editableFor?(name: string): EditableSpec[];
  /** For a writing tool that can say exactly what it will change (a setting): the card's label and preview, with the whole text when the preview cut some. Throws on bad input. */
  describe?(name: string, input: Record<string, unknown>): Promise<{ label: string; preview: string; full?: string; decider?: 'owner' | 'requester' } | null>;
  /** The connected account a tool belongs to; undefined for one that belongs to none. */
  providerOf?(name: string): string | undefined;
  /** The provider of each line of `accounts`, in the same order. */
  accountProviders?: string[];
  run(name: string, input: unknown): Promise<ToolOutcome>;
}

/** A step's line and kind (steps.ts); «other» when nothing more fits. */
export function step(text: string, kind: StepKind = 'other'): StepItem {
  return { text, kind };
}

/** What a connected account's steps are about, by its area in Conexiones (connectors.ts). */
const AREA_KINDS: Record<ConnectorArea, StepKind> = {
  Google: 'files',
  'Microsoft 365': 'files',
  'Redes sociales': 'social',
  'Facturas, cobros y banco': 'money',
  'Correo y marketing': 'mail',
  'Citas y formularios': 'calendar',
  'Ventas y clientes': 'people',
  'Equipo y tareas': 'tasks',
  'Web y tienda': 'web',
  'Documentos y reuniones': 'files',
  Automatizaciones: 'other',
};

/** Where an account's area says too little: Google's own apps that aren't documents. */
const PROVIDER_KINDS: Partial<Record<string, StepKind>> = { googlebusiness: 'social', youtube: 'social', searchconsole: 'web', analytics: 'web' };

/** The kind of a connected account's step, for a tool that doesn't say its own. */
export function stepKindOf(provider: string): StepKind {
  const area = CONNECTORS.find((c) => c.id === provider)?.area;
  return PROVIDER_KINDS[provider] ?? (area ? AREA_KINDS[area] : 'other');
}

/** The step of a tool nobody described. */
export const WORKING = step('Trabajando');

export const NO_TOOLS: AgentTools = {
  specs: [],
  accounts: [],
  stepFor: () => WORKING,
  writes: () => true,
  actionFor: (name) => name,
  run: async (name) => ({ content: `No existe la herramienta ${name}.`, isError: true }),
};

/**
 * Only the tools of the connected accounts one agent may use (agents.accounts,
 * set by an owner); null leaves every one except an explicit-grant connector's
 * (a bank): those need an owner to name them. A provider outside the catalogue
 * keeps the old behaviour.
 */
export function restrictTo(tools: AgentTools, allowed: readonly string[] | null | undefined): AgentTools {
  if (!tools.providerOf) return tools;
  const permits = (p: string) => (allowed == null ? grantedByDefault(p) : allowed.includes(p));
  const ok = (name: string) => {
    const p = tools.providerOf?.(name);
    return p === undefined ? allowed == null : permits(p);
  };
  const keep = (tools.accountProviders ?? []).map(permits);
  return {
    ...tools,
    specs: tools.specs.filter((s) => ok(s.name)),
    accounts: tools.accounts.filter((_, i) => keep[i]),
    accountProviders: tools.accountProviders?.filter((_, i) => keep[i]),
    run: (name, input) => (ok(name) ? tools.run(name, input) : NO_TOOLS.run(name, input)),
  };
}

/**
 * Only the tools that read: one that writes is not even offered, so nothing can become an approval
 * card (a draft's trial, agentTrial.ts). A tool whose input decides it (a guided access's request)
 * is offered and refused when a call would write.
 */
export function readOnly(tools: AgentTools): AgentTools {
  const specs = tools.specs.filter((s) => !tools.writes(s.name));
  const offered = new Set(specs.map((s) => s.name));
  return {
    ...tools,
    specs,
    writes: () => false,
    run: async (name, input) =>
      offered.has(name) && !tools.writes(name, input)
        ? tools.run(name, input)
        : { content: 'Esto es una prueba: solo puedes leer, ni escribir ni proponer nada.', isError: true },
  };
}

/** Two sets of tools as one; a name in both keeps the first's. */
export function mergeTools(a: AgentTools, b: AgentTools): AgentTools {
  const inA = new Set(a.specs.map((s) => s.name));
  const pick = (name: string) => (inA.has(name) ? a : b);
  return {
    specs: [...a.specs, ...b.specs.filter((s) => !inA.has(s.name))],
    accounts: [...a.accounts, ...b.accounts],
    accountProviders: [...(a.accountProviders ?? a.accounts.map(() => '')), ...(b.accountProviders ?? b.accounts.map(() => ''))],
    stepFor: (name) => pick(name).stepFor(name),
    writes: (name, input) => pick(name).writes(name, input),
    actionFor: (name) => pick(name).actionFor(name),
    editableFor: (name) => pick(name).editableFor?.(name) ?? [],
    describe: async (name, input) => (await pick(name).describe?.(name, input)) ?? null,
    providerOf: (name) => pick(name).providerOf?.(name),
    run: (name, input) => pick(name).run(name, input),
  };
}

/**
 * `base` with each of `more` that has any tool merged after it (the mailboxes', the finance providers'). One
 * without tools is left out, so `base` alone comes back as it is: restrictTo treats a set without providerOf apart.
 */
export function mergeAll(base: AgentTools, ...more: AgentTools[]): AgentTools {
  return more.reduce((acc, t) => (!t.specs.length ? acc : acc === NO_TOOLS ? t : mergeTools(acc, t)), base);
}

/**
 * `financeToolsFor` over the finance providers (server.ts): the organisation's preview list read once, and only the
 * providers on it asked for their tools, so an organisation with none (nearly every one) costs that one read per reply
 * or run. A provider that cannot be read costs only its own tools.
 */
export function financeToolsOf(
  previewsOf: (orgId: string) => Promise<readonly string[]>,
  sources: readonly (readonly [provider: string, tools: (orgId: string) => Promise<AgentTools>])[],
): (orgId: string) => Promise<AgentTools> {
  return async (orgId) => {
    const previews = await previewsOf(orgId);
    const open = sources.filter(([provider]) => previews.includes(provider));
    if (!open.length) return NO_TOOLS;
    const tools = await Promise.all(
      open.map(([provider, read]) =>
        read(orgId).catch((e: unknown) => {
          log.error('engine.finance.tools.failed', { provider, error: nameOnly(e) });
          return NO_TOOLS;
        }),
      ),
    );
    return mergeAll(NO_TOOLS, ...tools);
  };
}

/**
 * The finance providers' tools (ChatDeps/ActionDeps `financeToolsFor`, personal-finance.md), or none when they cannot be
 * read: a reply, a run or an approval never fails on them.
 */
export async function financeTools(deps: { financeToolsFor?(orgId: string): Promise<AgentTools> }, orgId: string): Promise<AgentTools> {
  if (!deps.financeToolsFor) return NO_TOOLS;
  return deps.financeToolsFor(orgId).catch((e: unknown) => {
    log.error('engine.finance.tools.failed', { error: nameOnly(e) });
    return NO_TOOLS;
  });
}
