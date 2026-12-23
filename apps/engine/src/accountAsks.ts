// An agent asking, in its message, for an account it lacks (docs/plans/ongoing/
// connector-in-chat.md). The agent calls `ask_for_account`; the reply's writer
// (chat.ts) turns the call into a card in the message, «Necesito acceso a
// Notion», and records it here. Once the account is connected, working and
// given to the agent, the chat asks the engine to let the agent go on
// (`resumeInThread` in chat.ts, through `askResumable`), which it does once.
//
// The agent can only ask. Connecting stays an owner signing in to the provider
// in the app, and giving an agent an account stays an owner's press: nothing
// here connects or grants anything.

import { type AccountAskPart, type AccountStates, accountNeed, accountStatesFrom, CONNECTORS, type CatalogueConnector, isAccountAskPart, type MessagePart, offeredConnectors } from '@ghostaff/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatAgent, Resumable } from './chat';
import { previewConnectors, Refusal } from './connections';
import { type AgentTools, step, type ToolOutcome, type ToolSpec } from './tools';

export const ASK_TOOL = 'ask_for_account';

const MAILBOXES = 'correo';

/** How an agent goes on once a mailbox it asked for is in: what is in it, at once (mail-from-direccion.md). */
export const MAILBOX_GO_ON =
  'Si solo se te pidió conectar el correo, di en una línea que ya está y cuenta en pocas líneas lo último que ha llegado (correo_buscar).';

/** Cards of this kind one message may carry. */
export const MAX_ASKS = 3;

export interface AskRecord {
  id: string;
  orgId: string;
  threadId: string;
  messageId: string;
  agentId: string;
  connector: string | null;
  name: string;
  need: AccountAskPart['need'];
  status: AccountAskPart['status'];
  /** The state of the message that carries the card. */
  messageState: 'working' | 'done' | 'failed';
}

/** The database as asking needs it (service role). */
export interface AskStore {
  /** The organisation's connected accounts (not its AI accounts), and whether each works. */
  accountStates(orgId: string): Promise<AccountStates>;
  /** The preview connectors (a bank) the organisation may see: the others are not offered to its agents. */
  previewConnectors(orgId: string): Promise<string[]>;
  propose(a: {
    orgId: string;
    threadId: string;
    messageId: string;
    agentId: string;
    connector: string | null;
    name: string;
    need: AccountAskPart['need'];
    requestedBy: string;
  }): Promise<string>;
  ask(id: string): Promise<AskRecord | null>;
  /** open → done; false when it was no longer open. */
  claim(id: string, userId: string): Promise<boolean>;
  /** done → open, when the agent could not go on after all (another reply was being written). */
  reopen(id: string): Promise<void>;
  /** Rewrites the card in its message, so everyone in the thread sees it change. */
  updateCard(messageId: string, askId: string, patch: Partial<AccountAskPart>): Promise<void>;
  /** How a member signs, for «Conectada por Ana». */
  memberName(orgId: string, userId: string): Promise<string | null>;
}

const key = (s: string) => s.trim().toLocaleLowerCase('es');

/**
 * The catalogue's connector the model named, by id or by name, among those the organisation is offered (a preview one
 * only on its allow-list); null when we have none for it.
 */
export function catalogueEntry(named: string, previews: readonly string[]): CatalogueConnector | null {
  const k = key(named);
  return offeredConnectors(previews).find((c) => c.id === k || key(c.name) === k) ?? null;
}

/** Whether a card in this message already asks for that account, by its name as the card shows it. */
export function alreadyAsked(already: readonly AccountAskPart[], name: string): boolean {
  return already.some((p) => key(p.name) === key(name));
}

/** What is missing for this agent to use the connector, or `have` when nothing is. */
export function needFor(
  connector: CatalogueConnector | null,
  states: AccountStates,
  agentAccounts: readonly string[] | null | undefined,
): AccountAskPart['need'] | 'have' {
  return accountNeed(connector?.id ?? null, states, agentAccounts);
}

/**
 * The tool as the model sees it: the catalogue the organisation is offered goes in its description, so the model picks
 * the id itself and never names a preview connector the organisation cannot see.
 */
export function askToolSpec(previews: readonly string[]): ToolSpec {
  const list = offeredConnectors(previews).map((c) => `${c.id}: ${c.name}`).join('\n');
  return {
    name: ASK_TOOL,
    description:
      'Ask for an outside account you need and do not have (a calendar, documents, invoices, a social network…). ' +
      'The person sees a card in your message with a button to connect it, or to give it to you; once it is there you are asked to go on. ' +
      'Use it instead of saying you cannot, then end your message saying what you will do once you have it. ' +
      'For mail (Gmail, iCloud, Yahoo, a domain\'s mailbox), ask for `correo`, also to add another mailbox when you have one: ' +
      'the card asks for the address, shows the provider\'s steps and takes the password in a secure field. Never ask for a password in the chat. ' +
      'Pass the id from this list, or the app\'s plain name when it is not on it:\n' +
      list,
    input_schema: {
      type: 'object',
      properties: {
        connector: { type: 'string', description: 'An id from the list, or the name of an app that is not on it.' },
        why: { type: 'string', description: 'In Spanish, one short line for the card: what you need it for («Para ver tus citas de esta semana»).' },
      },
      required: ['connector', 'why'],
    },
  };
}

/** The tool for an agent's set of tools, for its organisation. It only works inside a reply, which intercepts it (chat.ts). */
export function askTools(previews: readonly string[]): AgentTools {
  return {
    specs: [askToolSpec(previews)],
    accounts: [],
    accountProviders: [],
    stepFor: () => step('Pidiendo acceso', 'settings'),
    writes: () => false,
    actionFor: (name) => name,
    run: async () => ({ content: 'Solo se puede pedir una cuenta en una conversación.', isError: true }),
  };
}

const fail = (content: string): { outcome: ToolOutcome } => ({ outcome: { content, isError: true } });

/**
 * Turns one `ask_for_account` call into a card, recorded for the engine to
 * trust later. `already` holds the cards of this message so far.
 */
export async function proposeAsk(
  store: AskStore,
  at: { orgId: string; threadId: string; messageId: string; agentId: string; agentAccounts: readonly string[] | null | undefined; userId: string },
  input: unknown,
  already: readonly AccountAskPart[],
): Promise<{ part?: AccountAskPart; outcome: ToolOutcome }> {
  const i = (typeof input === 'object' && input !== null ? input : {}) as { connector?: unknown; why?: unknown };
  const named = typeof i.connector === 'string' ? i.connector.replace(/\s+/g, ' ').trim() : '';
  if (named.length < 1 || named.length > 80) return fail('Di qué cuenta necesitas: un id de la lista o el nombre de la aplicación.');
  const why = typeof i.why === 'string' ? i.why.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  const connector = catalogueEntry(named, await store.previewConnectors(at.orgId));
  const name = connector?.name ?? named;
  if (alreadyAsked(already, name)) return fail(`Ya has pedido ${name} en este mensaje.`);
  if (already.length >= MAX_ASKS) return fail(`Ya hay ${MAX_ASKS} peticiones en este mensaje: espera a tenerlas.`);
  const needed = needFor(connector, await store.accountStates(at.orgId), at.agentAccounts);
  // A mailbox or a bank is one of several: with one already, the card connects another (mail-from-direccion.md), or,
  // for a bank, renews one whose consent is over (the agent «has» banks while any one works: accountStatesFrom).
  const another = needed === 'have' && (connector?.kind === 'imap' || connector?.kind === 'bank');
  if (needed === 'have' && !another) return fail(`Ya tienes ${name}: usa sus herramientas.`);
  const need = needed === 'have' ? 'connect' : needed;
  const askId = await store.propose({
    orgId: at.orgId,
    threadId: at.threadId,
    messageId: at.messageId,
    agentId: at.agentId,
    connector: connector?.id ?? null,
    name,
    need,
    requestedBy: at.userId,
  });
  const part: AccountAskPart = {
    type: 'account_ask',
    askId,
    name,
    why,
    need,
    status: 'open',
    ...(connector ? { connector: connector.id } : {}),
    ...(another ? { another: true } : {}),
  };
  const content =
    need === 'unsupported'
      ? `Todavía no podemos conectar ${name}: la tarjeta deja pedirlo. Dilo así y, si hay otra forma de hacerlo, proponla.`
      : connector?.kind === 'imap' && need !== 'grant'
        ? `Tarjeta mostrada: quien es propietario ${another ? 'conecta otro buzón' : 'conecta su buzón'} en ella, aquí mismo: escribe la dirección, la tarjeta le da los pasos de su proveedor y pega la contraseña en su campo seguro. ` +
          'No le pidas la dirección ni la contraseña en el chat. Termina tu mensaje en una o dos líneas; te avisarán para que sigas en cuanto entre.'
        : another && connector?.kind === 'bank'
          ? 'Tarjeta mostrada: quien es propietario conecta otro banco o renueva el que ha caducado en ella, aquí mismo, eligiendo el banco. ' +
            'Termina tu mensaje en una o dos líneas; te avisarán para que sigas en cuanto entre.'
          : `Tarjeta mostrada: quien es propietario puede ${need === 'grant' ? `darte acceso a ${name}` : `conectar ${name}`} desde esta conversación. ` +
          'Termina tu mensaje diciendo qué harás cuando la tengas; no sigas con lo que la necesita. Te avisarán para que sigas.';
  return { part, outcome: { content, isError: false } };
}

/** The card, as the agent reads its own past message. */
export function askLine(p: AccountAskPart): string {
  const state = p.status === 'done' ? 'ya la tengo' : p.need === 'unsupported' ? 'todavía no se puede conectar' : 'todavía no la tengo';
  return `[Pedí acceso a ${p.name}: ${state}.]`;
}

/** The lines for the cards of a message, empty when it has none. */
export function askLines(parts: readonly MessagePart[]): string[] {
  return parts.filter(isAccountAskPart).map(askLine);
}

/**
 * An open ask, for the agent to go on once (`resumeInThread` in chat.ts): only
 * when the account is connected, working and given to the agent, and only once.
 */
export async function askResumable(store: AskStore, threadId: string, askId: string): Promise<Resumable> {
  const ask = await store.ask(askId);
  if (!ask || ask.threadId !== threadId) throw new Refusal(404, 'not_found', 'ask not found');
  if (ask.status !== 'open') throw new Refusal(409, 'already_done', 'the agent already went on');
  if (ask.messageState === 'working') throw new Refusal(409, 'still_writing', 'the agent is still writing that message');
  return {
    agentId: ask.agentId,
    name: ask.name,
    ...(ask.connector === MAILBOXES ? { goOnWith: MAILBOX_GO_ON } : {}),
    async ready(agent: ChatAgent) {
      const connector = (CONNECTORS as readonly CatalogueConnector[]).find((c) => c.id === ask.connector) ?? null;
      if (needFor(connector, await store.accountStates(agent.orgId), agent.accounts) !== 'have') {
        throw new Refusal(409, 'not_yet', 'the agent does not have that account yet');
      }
    },
    claim: (userId) => store.claim(ask.id, userId),
    release: async () => {
      await store.reopen(ask.id);
      // The card may already say who made it possible (settle): open again, so the app offers to go on.
      await store.updateCard(ask.messageId, ask.id, { status: 'open', doneBy: undefined });
    },
    settle: (who) => store.updateCard(ask.messageId, ask.id, { status: 'done', doneBy: who }),
    memberName: (userId) => store.memberName(ask.orgId, userId),
  };
}

/** The AskStore over Supabase with the service role. */
export function supabaseAskStore(admin: SupabaseClient): AskStore {
  const check = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error;
    return r.data;
  };
  return {
    async accountStates(orgId) {
      const rows = check(await admin.from('connections').select('provider, status').eq('org_id', orgId).eq('kind', 'account')) ?? [];
      return accountStatesFrom(rows as { provider: string; status: 'ok' | 'failing' }[]);
    },
    previewConnectors: (orgId) => previewConnectors(admin, orgId),
    async propose(a) {
      const r = check(
        await admin
          .from('account_asks')
          .insert({
            org_id: a.orgId,
            thread_id: a.threadId,
            message_id: a.messageId,
            agent_id: a.agentId,
            connector: a.connector,
            name: a.name.slice(0, 80),
            need: a.need,
            requested_by: a.requestedBy,
          })
          .select('id')
          .single(),
      );
      if (!r) throw new Error('ask not recorded');
      return r.id as string;
    },
    async ask(id) {
      const r = check(
        await admin
          .from('account_asks')
          .select('id, org_id, thread_id, message_id, agent_id, connector, name, need, status, messages(state)')
          .eq('id', id)
          .maybeSingle(),
      ) as Record<string, any> | null;
      if (!r) return null;
      const message = Array.isArray(r.messages) ? r.messages[0] : r.messages;
      return {
        id: r.id,
        orgId: r.org_id,
        threadId: r.thread_id,
        messageId: r.message_id,
        agentId: r.agent_id,
        connector: r.connector,
        name: r.name,
        need: r.need,
        status: r.status,
        messageState: message?.state ?? 'done',
      };
    },
    async claim(id, userId) {
      const rows =
        check(
          await admin
            .from('account_asks')
            .update({ status: 'done', done_by: userId, done_at: new Date().toISOString() })
            .eq('id', id)
            .eq('status', 'open')
            .select('id'),
        ) ?? [];
      return rows.length === 1;
    },
    async reopen(id) {
      check(await admin.from('account_asks').update({ status: 'open', done_by: null, done_at: null }).eq('id', id));
    },
    async updateCard(messageId, askId, patch) {
      const r = check(await admin.from('messages').select('parts').eq('id', messageId).maybeSingle());
      if (!r) return;
      const parts = (r.parts as MessagePart[]).map((p) => (isAccountAskPart(p) && p.askId === askId ? { ...p, ...patch } : p));
      check(await admin.from('messages').update({ parts }).eq('id', messageId));
    },
    async memberName(orgId, userId) {
      const r = check(await admin.from('memberships').select('display_name').eq('org_id', orgId).eq('user_id', userId).maybeSingle());
      return (r?.display_name as string | undefined) ?? null;
    },
  };
}
