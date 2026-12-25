import { ACCOUNT_PROVIDERS, type AccountAskPart, type AccountProvider, type AccountStates, type Agent, type ChatMessage, type Connection, accountNeed, accountsWithGrant, accountStatesFrom, connectorFor, isAccountAskPart } from '@ghostaff/shared';
import { CHAT_PAGE, EngineError, listConnectorRequests, listMessages, requestConnector, resumeAfterAccount, setAgentAccounts } from '@ghostaff/shared/services';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bankErrorMessage, bankResultMessage } from '../banks';
import { supabase } from '../supabase';
import { useAccountConnect } from './useAccountConnect';
import { useBankConnect } from './useBankConnect';
import { useConnections, useEngine } from './useConnections';

// What an agent's card asking for an account can do in a chat (docs/plans/
// ongoing/connector-in-chat.md): an owner connects it, gives it to the agent,
// or anyone asks us for an app we lack. Once the account is there the agent
// goes on: right after the press, or, when an owner connected it elsewhere,
// as soon as this chat sees it, if the card is in the agent's latest message.
// The engine checks it all again and goes on once, whoever asks.
// A mailbox (its form), a bank (its picker), Trade Republic (its login) and MyInvestor (its mails) connect in the
// card itself; then accountIn gives it to the agent.

/** What a chat screen lets an agent's card asking for an account do (AccountAskCard). */
export interface AskControls {
  /** The viewer is an owner: they connect accounts and give them to agents. */
  canConnect: boolean;
  /** The organisation the chat is in, for a mailbox card's form. */
  orgId: string | null;
  /** The organisation's owners, for «Lo conecta quien es propietario: Ana». */
  owners: string[];
  /** The organisation already asked us for this app. */
  requested(name: string): boolean;
  /** The account is there and the agent is about to go on. */
  resuming(askId: string): boolean;
  /** Connects, gives or asks for it; resolves with what went wrong, if anything. */
  act(ask: AccountAskPart): Promise<string | null>;
  /**
   * An account the card itself just connected, a mailbox by its form (mail-from-direccion.md), a bank by its picker,
   * Trade Republic by its login or MyInvestor from its mails (personal-finance.md): gives it to the agent that asked
   * if it doesn't have it yet, and lets it go on.
   * Resolves with what went wrong, if anything.
   */
  accountIn(ask: AccountAskPart): Promise<string | null>;
  /** Signs in at the bank picked in a card asking for a bank, coming back to this chat; what the person reads, null when they closed the bank's page. */
  connectBank(bank: string): Promise<{ text: string; ok: boolean } | null>;
  /** An app password the person pasted in the chat, handed to this card's form; undefined when none was. */
  offered(askId: string): string | undefined;
  /** Hands a pasted app password to the latest open mailbox card; false when there is none the viewer can fill. */
  offerPassword(password: string): Promise<boolean>;
}

/** Whether a card asks for a connector of this kind. */
const asksForKind = (ask: AccountAskPart, kind: string): boolean =>
  !!ask.connector && (ACCOUNT_PROVIDERS as readonly string[]).includes(ask.connector) && connectorFor(ask.connector as AccountProvider).kind === kind;

/** A card asking for a mailbox, which connects with its own form rather than a sign-in. */
export const isMailboxAsk = (ask: AccountAskPart): boolean => asksForKind(ask, 'imap');

/** A card asking for a bank, which connects by picking the bank first (BankPicker). */
export const isBankAsk = (ask: AccountAskPart): boolean => asksForKind(ask, 'bank');

/** A card asking for a broker signed in with its own login (Trade Republic: TradeRepublicForm). */
export const isLoginAsk = (ask: AccountAskPart): boolean => asksForKind(ask, 'login');

/** A card asking for a provider read from its mails (MyInvestor: MailSourceConnect). */
export const isMailSourceAsk = (ask: AccountAskPart): boolean => asksForKind(ask, 'mail');

type Where = { threadId: string; agentId: string | null };

/** The open asks of the agent's latest message whose account is now there: the agent can go on. */
export function asksToResume(messages: readonly ChatMessage[], ready: (ask: AccountAskPart, agentId: string | null) => boolean): Array<{ threadId: string; askId: string }> {
  const latest = [...messages].reverse().find((m) => m.authorKind === 'agent');
  if (!latest || latest.state !== 'done') return [];
  return latest.parts
    .filter(isAccountAskPart)
    // A card for another mailbox or bank goes on only once its own form or picker connects one: the agent «has» it already.
    .filter((a) => a.status === 'open' && a.need !== 'unsupported' && !a.another && ready(a, latest.authorAgentId))
    .map((a) => ({ threadId: latest.threadId, askId: a.askId }));
}

/** Each provider's health, by the rule the engine uses too (accountStatesFrom). */
export const accountStates = (items: readonly Pick<Connection, 'kind' | 'provider' | 'status'>[]): AccountStates =>
  accountStatesFrom(items.filter((i) => i.kind === 'account'));

/** The newest open card asking for a mailbox with its form. */
const openMailboxAsk = (messages: readonly ChatMessage[]): AccountAskPart | undefined =>
  [...messages]
    .reverse()
    .flatMap((m) => m.parts.filter(isAccountAskPart))
    .find((a) => a.status === 'open' && isMailboxAsk(a) && a.need !== 'grant');

export function useAccountAsks(opts: {
  orgId: string | null;
  messages: readonly ChatMessage[];
  agents: readonly Agent[];
  reloadAgents: () => Promise<void>;
  owners: string[];
  isOwner: boolean;
  /** Where the connect's sign-in comes back to: this chat. */
  returnPath: string;
}): AskControls {
  const { orgId, messages, agents, reloadAgents, owners, isOwner, returnPath } = opts;
  const engine = useEngine();
  const { items } = useConnections(orgId);
  const { connect } = useAccountConnect(orgId);
  const { connect: connectBankAt } = useBankConnect(orgId);
  const [requested, setRequested] = useState<ReadonlySet<string>>(new Set());
  const [resuming, setResuming] = useState<ReadonlySet<string>>(new Set());
  const [offer, setOffer] = useState<{ askId: string; password: string } | null>(null);
  // Asks this screen already let go on, so a render never asks twice.
  const tried = useRef(new Set<string>());

  const states = useMemo(() => accountStates(items), [items]);
  const connectedProviders = useMemo(() => items.filter((i) => i.kind === 'account').map((i) => i.provider), [items]);
  const where = useMemo(() => {
    const m = new Map<string, Where>();
    for (const msg of messages) for (const p of msg.parts) if (isAccountAskPart(p)) m.set(p.askId, { threadId: msg.threadId, agentId: msg.authorAgentId });
    return m;
  }, [messages]);
  const ready = useCallback(
    (ask: AccountAskPart, agentId: string | null) => accountNeed(ask.connector, states, agents.find((a) => a.id === agentId)?.accounts) === 'have',
    [states, agents],
  );

  // The names the organisation asked us for, once there is a card for an app we lack.
  const asksForAppsWeLack = useMemo(() => messages.some((m) => m.parts.some((p) => isAccountAskPart(p) && p.need === 'unsupported')), [messages]);
  useEffect(() => {
    if (!orgId || !asksForAppsWeLack) return;
    let live = true;
    listConnectorRequests(supabase, orgId)
      .then((rs) => live && setRequested(new Set(rs.map((r) => r.name.toLocaleLowerCase('es')))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [orgId, asksForAppsWeLack]);

  /** Lets the agent go on; resolves with what the person should read if it can't. */
  const resume = useCallback(
    async (askId: string): Promise<string | null> => {
      const w = where.get(askId);
      if (!engine || !w || tried.current.has(askId)) return null;
      tried.current.add(askId);
      setResuming((s) => new Set(s).add(askId));
      try {
        await resumeAfterAccount(engine, w.threadId, askId);
        return null;
      } catch (e) {
        const code = e instanceof EngineError ? e.code : 'failed';
        if (code === 'already_done') return null;
        // Not theirs to make the agent go on (they may only read here): don't ask again.
        if (code === 'not_allowed') return 'Solo puede hacerlo quien escribe en esta conversación.';
        // Worth another go later: the agent was answering, or the connection hadn't reached the engine.
        tried.current.delete(askId);
        if (code === 'busy') return 'Está contestando otra cosa. Vuelve a pulsar cuando acabe.';
        if (code === 'not_yet') return 'Todavía no le llega. Revisa en su página qué cuentas puede usar.';
        return 'No he podido seguir. Vuelve a pulsar en un momento.';
      } finally {
        setResuming((s) => {
          const next = new Set(s);
          next.delete(askId);
          return next;
        });
      }
    },
    [engine, where],
  );

  // An account connected elsewhere (Conexiones, another phone): the agent goes on when this chat sees it.
  useEffect(() => {
    for (const r of asksToResume(messages, ready)) if (!tried.current.has(r.askId)) void resume(r.askId);
  }, [messages, ready, resume]);

  const act = useCallback(
    async (ask: AccountAskPart): Promise<string | null> => {
      if (!orgId) return null;
      if (ask.need === 'unsupported') {
        await requestConnector(supabase, orgId, ask.name);
        setRequested((s) => new Set(s).add(ask.name.toLocaleLowerCase('es')));
        return null;
      }
      if (!ask.connector) return null;
      if (ask.need === 'grant') {
        const agent = agents.find((a) => a.id === where.get(ask.askId)?.agentId);
        if (!agent) return 'Este agente ya no está en el equipo.';
        // The same function as the agent's tools page: an owner gives it one more account.
        // An explicit-grant connector (a bank) turns «every account» into a list, or the ask would never be met.
        await setAgentAccounts(supabase, agent.id, accountsWithGrant(agent.accounts ?? null, connectedProviders, ask.connector));
        await reloadAgents();
        return resume(ask.askId);
      }
      const note = await connect(ask.connector as AccountProvider, returnPath);
      if (!note) return null; // they closed the sign-in
      if (!note.ok) return note.text;
      return resume(ask.askId);
    },
    [orgId, agents, where, reloadAgents, resume, connect, returnPath, connectedProviders],
  );

  const accountIn = useCallback(
    async (ask: AccountAskPart): Promise<string | null> => {
      setOffer((o) => (o?.askId === ask.askId ? null : o));
      const agent = agents.find((a) => a.id === where.get(ask.askId)?.agentId);
      if (!agent) return 'Este agente ya no está en el equipo.';
      // The owner connecting it for this agent is the press that gives it: to an agent that reads only some accounts,
      // and, for an explicit-grant connector (a bank), to one on «every account» too, whose list becomes explicit.
      if (ask.connector) {
        const current = agent.accounts ?? null;
        const next = accountsWithGrant(current, connectedProviders, ask.connector);
        if (next !== null && (current === null || next.length !== current.length)) {
          await setAgentAccounts(supabase, agent.id, next);
          await reloadAgents();
        }
      }
      return resume(ask.askId);
    },
    [agents, where, reloadAgents, resume, connectedProviders],
  );

  const connectBank = useCallback(
    async (bank: string): Promise<{ text: string; ok: boolean } | null> => {
      try {
        const result = await connectBankAt(bank, returnPath);
        return result ? bankResultMessage(result) : null;
      } catch (e) {
        return { text: bankErrorMessage(e), ok: false };
      }
    },
    [connectBankAt, returnPath],
  );

  // The card a pasted password goes to: the newest open mailbox card, for someone who can connect one.
  const offerPassword = useCallback(
    async (password: string): Promise<boolean> => {
      if (!isOwner) return false;
      let ask = openMailboxAsk(messages);
      const threadId = messages.find((m) => m.threadId)?.threadId;
      // The chat may have loaded only its latest messages.
      if (!ask && threadId && messages.length < CHAT_PAGE) {
        ask = openMailboxAsk(
          await listMessages(supabase, threadId, CHAT_PAGE).catch((e: unknown) => {
            console.warn('[chat] looking for the mailbox card', e);
            return [];
          }),
        );
      }
      if (ask) setOffer({ askId: ask.askId, password });
      return !!ask;
    },
    [isOwner, messages],
  );

  return useMemo(
    () => ({
      canConnect: isOwner,
      orgId,
      owners,
      requested: (name: string) => requested.has(name.toLocaleLowerCase('es')),
      resuming: (askId: string) => resuming.has(askId),
      act,
      accountIn,
      connectBank,
      offered: (askId: string) => (offer?.askId === askId ? offer.password : undefined),
      offerPassword,
    }),
    [isOwner, orgId, owners, requested, resuming, act, accountIn, connectBank, offer, offerPassword],
  );
}
