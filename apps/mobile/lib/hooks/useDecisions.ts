import { describeError, withTimeout } from '@ghostaff/shared';
import type { Answer, Decision, DecisionAnswer } from '@ghostaff/shared';
import { RULE_KIND } from '@ghostaff/shared';
import {
  countWaiting,
  getDecision,
  listAskedDecisions,
  listDecidedDecisions,
  listHeldQuestions,
  listMyActionSnoozes,
  listMySnoozes,
  listOpenDecisions,
  listPendingActions,
  listPhotoProposals,
  okStreak,
  snoozeAction,
  snoozeDecision,
  sortInbox,
  unanswerDecision,
  unsnoozeAction,
  unsnoozeDecision,
  type AnswerInput,
  type EngineAccess,
} from '@ghostaff/shared/services';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionFailed } from '../answerCard';
import { cardsAside, deckOf, tomorrowMorning, withPassed } from '../deck';
import { databaseNow, giveAnswer } from '../giveAnswer';
import { answerWithWords } from '../writeAboutCard';
import { fetchShared, peekCache, readCache, useCached, writeCache } from '../cache';
import { connection } from '../connection';
import { useActiveOrg } from '../org/ActiveOrgContext';
import { supabase } from '../supabase';
import { useEngine } from './useConnections';


/**
 * How long a list waits for the database before saying so. A load that hangs (a
 * request the phone sent into a dead network) would otherwise spin forever; after
 * this it becomes the error state, with «Reintentar» (after Órdago's useOfflineGrace).
 */
export const LIST_GRACE_MS = 15_000;

/** A list of one organisation's decisions, loaded by `fetch` and kept under `name` (cache.ts), with a reload. */
function useDecisionList(orgId: string | null, name: string, fetch: (orgId: string) => Promise<Decision[]>) {
  const read = useCallback(() => withTimeout(LIST_GRACE_MS, fetch(orgId!)), [orgId, fetch]);
  const { data, ...rest } = useCached<Decision[]>(orgId ? `${name}:${orgId}` : null, orgId ? read : null, []);
  return { decisions: data, ...rest };
}

// The open decisions and, beside them, the agents' actions waiting for this
// person's OK (decision-model.md, PR 3) and the blocks they propose for their
// photos (agent-photo.md, PR 3). Both are a nicety on top, as which decisions wait
// for their next morning is: if they cannot be read, the decisions still are.
const fetchOpen = async (orgId: string) => {
  const [decisions, held, actions, proposals] = await Promise.all([
    listOpenDecisions(supabase, orgId),
    listHeldQuestions(supabase, [orgId]).catch(() => []),
    listPendingActions(supabase, orgId).catch(() => []),
    listPhotoProposals(supabase, orgId).catch(() => []),
  ]);
  const later = new Set(held.map((h) => h.id));
  return sortInbox([...decisions.map((d) => (later.has(d.id) ? { ...d, held: true } : d)), ...actions, ...proposals]);
};

/** What the person put aside, decisions and OK cards, by id. */
const fetchAside = (orgId: string) =>
  fetchShared(`aside:${orgId}`, () =>
    Promise.all([listMySnoozes(supabase, orgId).catch(() => ({})), listMyActionSnoozes(supabase, orgId).catch(() => ({}))]).then(([d, a]) => ({ ...d, ...a }) as Record<string, string>),
  );
const fetchDecided = (orgId: string) => listDecidedDecisions(supabase, orgId);

// Every list of open decisions on screen (the deck, the tab's count, the
// sidebar's) reloads when an answer is given or taken back anywhere.
const inboxListeners = new Set<() => void>();
export function inboxChanged() {
  for (const f of inboxListeners) f();
}

/** Calls `f` each time a decision is answered or taken back on this phone; returns how to stop. */
export function onInboxChange(f: () => void): () => void {
  inboxListeners.add(f);
  return () => {
    inboxListeners.delete(f);
  };
}

/** The open decisions of one organisation and the OK cards waiting for the person, what waits first. */
export function useInbox(orgId: string | null) {
  const list = useDecisionList(orgId, 'inbox', fetchOpen);
  const { reload } = list;
  useEffect(() => {
    return onInboxChange(() => void reload());
  }, [reload]);
  return list;
}

/** What the organisation has answered, newest first: Registro. */
export function useDecided(orgId: string | null) {
  return useDecisionList(orgId, 'decided', fetchDecided);
}

/** How many decisions wait in each of the person's organisations; empty until loaded or on error. */
export function useWaitingCounts(orgIds: string[]) {
  const key = orgIds.join(',');
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    let alive = true;
    countWaiting(supabase, key ? key.split(',') : [])
      .then((c) => alive && setCounts(c))
      .catch(() => alive && setCounts({})); // the counts are a nicety; switching still works without them
    return () => {
      alive = false;
    };
  }, [key]);
  return counts;
}

/** The lists a decision may be kept in, the answered ones first: a copy from before its answer must not win. */
const keptIn = (orgId: string) => [`decided:${orgId}`, `inbox:${orgId}`];

/**
 * The decision among those of a kept list. Not a rule: its card copies the text to sign as it opens, so it waits for
 * the read, or somebody could sign words changed since. An action or a photo's proposal has a screen of its own (useCard).
 */
const keptAmong = (list: Decision[] | undefined, id: string) => list?.find((d) => d.id === id && d.kind !== RULE_KIND && !d.action && !d.proposal) ?? null;

function peekDecision(id: string | undefined, orgId: string | null): Decision | null {
  if (!id || !orgId) return null;
  for (const key of keptIn(orgId)) {
    const kept = keptAmong(peekCache<Decision[]>(key), id);
    if (kept) return kept;
  }
  return null;
}

async function readKeptDecision(id: string, orgId: string): Promise<Decision | null> {
  for (const key of keptIn(orgId)) {
    const kept = keptAmong(await readCache<Decision[]>(key), id);
    if (kept) return kept;
  }
  return null;
}

/** Takes an answer back. The list of answered ones is read again only in Registro: until then its copy would show the decision answered. */
async function takeAnswerBack(id: string, orgId: string): Promise<Decision> {
  const decision = await unanswerDecision(supabase, id);
  const key = `decided:${orgId}`;
  // Read from the phone first, then taken as it is now: somebody else may have signed in meanwhile.
  void readCache(key).then(() => {
    const kept = peekCache<Decision[]>(key);
    if (kept?.some((d) => d.id === id)) writeCache(key, kept.filter((d) => d.id !== id));
  });
  return decision;
}

/** `answered`: the database has said, even that there is no such decision, and what the phone kept no longer counts. */
type Shown = { id: string | undefined; decision: Decision | null; loading: boolean; error: string | null; answered: boolean };

/**
 * One decision, shown at once as a list last had it (Decisiones, Registro) and read again underneath; `loading` only
 * while there is nothing to show.
 */
export function useDecision(id: string | undefined) {
  const { active } = useActiveOrg();
  const engine = useEngine();
  const orgId = active?.id ?? null;
  const start = (): Shown => {
    const decision = peekDecision(id, orgId);
    return { id, decision, loading: !decision, error: null, answered: false };
  };
  const [shown, setShown] = useState<Shown>(start);
  // Another decision on the same screen: never the one before under its id.
  const current = shown.id === id ? shown : start();
  if (current !== shown) setShown(current);
  const { decision, loading, error } = current;
  /** Changes what is shown, unless it is another decision's by now. */
  const show = useCallback((change: (s: Shown) => Partial<Shown>) => setShown((s) => (s.id === id ? { ...s, ...change(s) } : s)), [id]);

  // The latest read or answer wins: an earlier read that lands after it is dropped.
  const turn = useRef(0);
  const read = useCallback(() => {
    if (!id) return;
    const n = ++turn.current;
    getDecision(supabase, id)
      .then((d) => {
        if (n !== turn.current) return;
        show(() => ({ decision: d, loading: false, error: null, answered: true }));
      })
      .catch((e: unknown) => {
        if (n === turn.current) show(() => ({ loading: false, error: describeError(e).text }));
      });
  }, [id, show]);
  // Nothing in memory as it opened: what the phone kept, unless the database answered first.
  useEffect(() => {
    if (!id || !orgId) return;
    let alive = true;
    const keep = (kept: Decision | null) => {
      if (alive && kept) show((s) => (s.decision || s.answered ? {} : { decision: kept, loading: false }));
    };
    const known = peekDecision(id, orgId);
    if (known) keep(known);
    else void readKeptDecision(id, orgId).then(keep);
    return () => {
      alive = false;
    };
  }, [id, orgId, show]);
  // Read again when any decision is answered on this phone: the same one can be on screen twice, as a
  // card in its chat and opened whole.
  useEffect(() => {
    read();
    const stop = onInboxChange(read);
    const stopBack = connection.onBack(read);
    return () => {
      turn.current++;
      stop();
      stopBack();
    };
  }, [read]);

  // OKs in a row for this agent and kind: shown as progress toward autonomy.
  const [streak, setStreak] = useState<number | null>(null);
  const streakKey = decision && decision.kind !== RULE_KIND ? `${decision.orgId}|${decision.proposedBy}|${decision.kind}` : null;
  useEffect(() => {
    if (!decision || !streakKey) return;
    let alive = true;
    okStreak(supabase, decision)
      .then((n) => alive && setStreak(n))
      .catch(() => alive && setStreak(null)); // progress is a nicety; the decision still works without it
    return () => {
      alive = false;
    };
    // Refetch only when the agent or kind changes, or after an answer.
  }, [streakKey, decision?.answer?.at]);

  const me = active?.displayName ?? '';
  const now = useRef(decision);
  now.current = decision;
  /**
   * Shows the decision as `local` makes it at once (AGENTS.md, «It feels instant»), then as the database answers.
   * Refused, it may have been answered elsewhere meanwhile: it goes back as it was, and is read again.
   */
  const write = useCallback(
    async (local: (d: Decision) => Decision, f: () => Promise<Decision>) => {
      const before = now.current;
      // A read already on its way is from before this: it would undo what is shown.
      turn.current++;
      if (before) show(() => ({ decision: local(before) }));
      try {
        const d = await f();
        turn.current++;
        show(() => ({ decision: d, loading: false, answered: true }));
        inboxChanged();
      } catch (e) {
        turn.current++;
        show(() => ({ decision: before }));
        read();
        throw e;
      }
    },
    [read, show],
  );

  const answer = useCallback(async (input: Omit<AnswerInput, 'decisionId'>) => {
    if (!id) return;
    const given: DecisionAnswer = {
      // With options the database works out ok or no; the chosen option is what the card says.
      answer: input.answer ?? 'ok',
      byName: me,
      at: new Date(databaseNow()).toISOString(),
      note: input.note ?? null,
      signedText: input.signedText ?? null,
      source: 'app',
      option: input.option ?? null,
      writtenBackAt: null,
    };
    await write((d) => ({ ...d, answer: given }), () => giveAnswer(engine, { ...input, decisionId: id }));
  }, [engine, id, me, write]);

  const takeBack = useCallback(async () => {
    // The decision's own organisation: a link may open one of another.
    const of = now.current?.orgId;
    if (id && of) await write((d) => ({ ...d, answer: null }), () => takeAnswerBack(id, of));
  }, [id, write]);

  return { decision, loading, error, answer, takeBack, streak };
}

/** Those of `ids` still waiting for an answer. */
export async function openDecisionsOf(ids: string[]): Promise<Decision[]> {
  const all = await Promise.all(ids.map((id) => getDecision(supabase, id)));
  return all.filter((d): d is Decision => !!d && !d.answer && !d.closedAt);
}

/** A decision answered in the person's own words from a chat's box (decision-in-chat.md). */
export async function answerInWords(engine: EngineAccess | null, id: string, words: string): Promise<void> {
  await giveAnswer(engine, { decisionId: id, answer: 'nota', note: words });
  inboxChanged();
}

/** The kinds of card that open on a screen of their own beside a decision's (card-screen.md, PR 1). */
export type CardKind = 'accion' | 'foto';

/**
 * An agent's action waiting for an OK (by its id) or a photo's proposal (by its agent), for its
 * screen: undefined while it loads or when it couldn't be read (`error` says why), null when it
 * no longer waits (answered elsewhere).
 */
export function useCard(orgId: string | null, kind: CardKind, id: string | undefined) {
  const [card, setCard] = useState<Decision | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // Read again each time the screen comes back to the front: from the agent's chat or its
  // page it may have been answered meanwhile, and its buttons would only meet a refusal.
  useFocusEffect(
    useCallback(() => {
      if (!orgId || !id) return;
      let alive = true;
      const read = () =>
        withTimeout(LIST_GRACE_MS, kind === 'accion' ? listPendingActions(supabase, orgId) : listPhotoProposals(supabase, orgId))
          .then((list) => {
            if (!alive) return;
            setCard(list.find((c) => (kind === 'accion' ? c.action?.id === id : c.proposal?.agentId === id)) ?? null);
            setError(null);
          })
          .catch((e: unknown) => alive && setError(describeError(e).text));
      void read();
      const stop = connection.onBack(() => void read());
      return () => {
        alive = false;
        stop();
      };
    }, [orgId, kind, id]),
  );
  return { card, error };
}

/**
 * What the person did to the last card, so it can be undone (an OK card's «Aprobar» or «No» cannot: it has run).
 * `next` passed it over to the end of today's queue (empresa-equipo-decision.md, decision 7).
 */
export type DeckMove = { decision: Decision; kind: Answer | 'later' | 'next'; option?: string };

/** The person's words to the agent and a rule's text as signed, given with an answer. */
export type AnswerWords = { note?: string; signedText?: string };

/**
 * The decision deck (three-tabs.md, decision 7): the cards that wait for the
 * person, one at a time, and what they do with the top one. A card leaves at
 * once and comes back if the database says no; the last move can be undone.
 */
export function useDeck(orgId: string | null, userId: string | null = null) {
  const inbox = useInbox(orgId);
  const engine = useEngine();
  const [storedAside, setAside] = useState<Record<string, string>>({});
  // Photo proposals put aside on this screen: they come back when the app starts again.
  const [localAside, setLocalAside] = useState<Record<string, string>>({});
  const aside = useMemo(() => ({ ...storedAside, ...localAside }), [storedAside, localAside]);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  // Answers on their way: a reload keeps those cards out, or one could come back and be answered twice.
  const inFlight = useRef(new Set<string>());
  const [showAside, setShowAside] = useState(false);
  // The cards passed over with a swipe down, in that order: at the end of the queue, on this screen only.
  const [passed, setPassed] = useState<string[]>([]);
  useEffect(() => setPassed([]), [orgId]);
  const [last, setLast] = useState<DeckMove | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { reload: reloadInbox } = inbox;

  // The cards the person asked their agent about («Preguntaste»); a nicety, so a failure leaves those known. Read with
  // the deck and not after it: asking changes nothing in the open decisions.
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  // The latest read: one for another organisation, or from before, that lands late is dropped.
  const askedTurn = useRef(0);
  const readAsked = useCallback(() => {
    const mine = ++askedTurn.current;
    if (!orgId || !userId) return;
    void listAskedDecisions(supabase, orgId, userId)
      .then((s) => mine === askedTurn.current && setAsked(s))
      .catch(() => undefined);
  }, [orgId, userId]);
  useEffect(() => {
    readAsked();
    const stop = onInboxChange(readAsked);
    const stopBack = connection.onBack(readAsked);
    return () => {
      askedTurn.current++;
      setAsked(new Set());
      stop();
      stopBack();
    };
  }, [readAsked]);

  const reload = useCallback(async () => {
    if (!orgId) return;
    readAsked();
    const [snoozes] = await Promise.all([fetchAside(orgId), reloadInbox()]);
    setAside(snoozes);
    setGone(new Set(inFlight.current));
  }, [orgId, reloadInbox, readAsked]);

  // What was put aside last time comes with the deck kept on the phone, so those cards don't flash in before the read.
  useEffect(() => {
    if (!orgId) return;
    let alive = true;
    let answered = false;
    void readCache<Record<string, string>>(`aside:${orgId}`).then((kept) => alive && !answered && kept && setAside(kept));
    void fetchAside(orgId).then((a) => {
      answered = true;
      if (alive) setAside(a);
    });
    return () => {
      alive = false;
    };
  }, [orgId]);

  const cards = useMemo(() => withPassed(deckOf(inbox.decisions, aside, { showAside, gone }), passed), [inbox.decisions, aside, showAside, gone, passed]);
  const later = useMemo(() => cardsAside(inbox.decisions, aside), [inbox.decisions, aside]);

  const leave = (id: string) => setGone((g) => new Set(g).add(id));
  const stay = (id: string) =>
    setGone((g) => {
      const n = new Set(g);
      n.delete(id);
      return n;
    });

  const act = useCallback(async (decision: Decision, kind: DeckMove['kind'], option?: string, words?: AnswerWords) => {
    setError(null);
    if (kind === 'next') {
      setPassed((p) => [...p.filter((id) => id !== decision.id), decision.id]);
      setLast({ decision, kind });
      return;
    }
    leave(decision.id);
    inFlight.current.add(decision.id);
    try {
      if (kind !== 'later') await answerWithWords(engine, decision, kind, option, words);
      else if (decision.proposal) {
        // A photo's proposal has no snooze of its own: «Más tarde» holds only on this screen.
        setLocalAside((a) => ({ ...a, [decision.id]: tomorrowMorning().toISOString() }));
      } else {
        const until = tomorrowMorning();
        await (decision.action ? snoozeAction(supabase, decision.action.id, until) : snoozeDecision(supabase, decision.id, until));
        setAside((a) => ({ ...a, [decision.id]: until.toISOString() }));
        void fetchAside(decision.orgId).catch(() => undefined); // what the phone keeps, for the next launch
      }
      setLast({ decision, kind, ...(option ? { option } : {}) });
      if (kind !== 'later') inboxChanged();
    } catch (e) {
      if (e instanceof ActionFailed) {
        // It ran and failed: it no longer waits, so it doesn't come back; what went wrong is said.
        setError(e.message);
        inboxChanged();
        return;
      }
      stay(decision.id);
      setError(decision.action && kind !== 'later' ? 'No se ha podido. Inténtalo otra vez, o desde la conversación.' : describeError(e).text);
    } finally {
      inFlight.current.delete(decision.id);
    }
  }, [engine]);

  const clearLast = useCallback(() => setLast(null), []);

  const undo = useCallback(async () => {
    if (!last) return;
    setError(null);
    const { decision, kind } = last;
    setLast(null);
    if (kind === 'next') {
      setPassed((p) => p.filter((id) => id !== decision.id));
      return;
    }
    try {
      if ((decision.action || decision.proposal) && kind !== 'later') return; // it has run: nothing to take back
      if (decision.proposal) {
        setLocalAside((a) => {
          const n = { ...a };
          delete n[decision.id];
          return n;
        });
      } else if (kind === 'later') {
        await (decision.action ? unsnoozeAction(supabase, decision.action.id) : unsnoozeDecision(supabase, decision.id));
        void fetchAside(decision.orgId).catch(() => undefined);
        setAside((a) => {
          const n = { ...a };
          delete n[decision.id];
          return n;
        });
      } else {
        await takeAnswerBack(decision.id, decision.orgId);
        inboxChanged();
      }
      stay(decision.id);
    } catch (e) {
      setError(describeError(e).text);
    }
  }, [last]);

  return {
    cards,
    asked,
    later,
    showAside,
    setShowAside,
    loading: inbox.loading,
    /** The open decisions have been read since the app opened. */
    answeredThisLaunch: inbox.answeredThisLaunch,
    loadError: inbox.error,
    error,
    last,
    clearLast,
    act,
    undo,
    reload,
  };
}
