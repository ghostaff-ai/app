// Dirección's interview of a space (docs/plans/ongoing/direccion-goes-after-you.md, PR 1). In a
// space's first days Dirección asks what it needs to know, one question at a time, in its own
// words: these are the topics, in order, for a person's own space and for a company. The engine
// keeps which are answered (supabase/migrations/20261201900000_space_interviews.sql); the chat's
// header shows how far it is.
//
// Dirección is generic (Jaime, 2026-12-01): no topic leans on one kind of person.

import type { OrganizationKind } from './models';

export const INTERVIEW_STATUSES = ['offered', 'open', 'done', 'declined'] as const;
export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

export interface InterviewTopic {
  /** What the engine stores and Dirección names when it marks the topic answered. */
  key: string;
  /** What Dirección wants to find out, as it reads it: it asks in its own words. */
  ask: string;
}

export const INTERVIEW_TOPICS: Record<OrganizationKind, readonly InterviewTopic[]> = {
  personal: [
    { key: 'oficio', ask: 'a qué se dedica y cómo es un día normal suyo' },
    { key: 'herramientas', ask: 'dónde le llega todo cada día: correo, calendario, WhatsApp, notas u otras apps' },
    { key: 'vida', ask: 'qué le importa fuera del trabajo (dinero, casa, gente, deporte, salud…: lo que saque)' },
    { key: 'objetivo', ask: 'qué quiere que Ghostaff haga por él o ella: qué le quitaría trabajo o preocupaciones' },
  ],
  company: [
    { key: 'empresa', ask: 'qué hace la empresa, a quién vende y quién la forma' },
    { key: 'herramientas', ask: 'qué usan para trabajar (correo, facturación, tienda, redes) y dónde está hoy la información' },
    { key: 'rutina', ask: 'qué trabajo se repite cada semana o cada mes' },
    { key: 'objetivo', ask: 'qué quieren que Ghostaff haga por la empresa: qué les quitaría trabajo' },
  ],
};

export interface SpaceInterview {
  orgId: string;
  status: InterviewStatus;
  /** Keys of the topics answered. */
  covered: string[];
}

/** How far the interview is: topics answered of the space's, and those still to ask, in order. */
export function interviewProgress(kind: OrganizationKind, covered: readonly string[]): { done: number; total: number; left: InterviewTopic[] } {
  const topics = INTERVIEW_TOPICS[kind];
  const left = topics.filter((t) => !covered.includes(t.key));
  return { done: topics.length - left.length, total: topics.length, left };
}

/** «Conociéndote · 2 de 4» (or «Conociendo la empresa»): the chat's header while the interview goes on. */
export function interviewLine(kind: OrganizationKind, covered: readonly string[]): string {
  const { done, total } = interviewProgress(kind, covered);
  return `${kind === 'personal' ? 'Conociéndote' : 'Conociendo la empresa'} · ${done} de ${total}`;
}
