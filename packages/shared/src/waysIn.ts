// Ways in (docs/plans/ongoing/direccion-goes-after-you.md, «Proposing a way in»): how what a person
// lives reaches Dirección without them retelling it. Dirección proposes one at a time, with the
// benefit in one line, and never again after a no (`ways_in`,
// supabase/migrations/20261202200000_ways_in.sql). Only ways that exist are here; later steps add
// theirs (the Action button's voice note once step 3 lands, forwarding mail).

import type { OrganizationKind } from './models';

export const WAY_KEYS = ['correo', 'calendario', 'whatsapp', 'compartir', 'preguntas'] as const;
export type WayKey = (typeof WAY_KEYS)[number];

export interface WayIn {
  key: WayKey;
  /** What the card's title says. */
  name: string;
  /** The spaces it fits: a person's WhatsApp and Dirección's questions are a personal space's. */
  spaces: readonly OrganizationKind[];
  /**
   * How it is done: through a connection (done once one of `providers` is connected), on a screen
   * of the app (done once its thing exists), or by steps the person follows and confirms («Ya está»).
   */
  how: 'connection' | 'screen' | 'steps';
  /** For a connection: the connections (connectors.ts ids) that count. */
  providers?: readonly string[];
  /** For steps: what to do, in order. */
  steps?: readonly string[];
  /** For steps: the platform it exists on, when it is one. */
  platform?: 'ios';
}

export const WAYS_IN: readonly WayIn[] = [
  { key: 'correo', name: 'Conectar tu correo', spaces: ['personal', 'company'], how: 'connection', providers: ['correo', 'microsoft'] },
  { key: 'calendario', name: 'Conectar tu calendario', spaces: ['personal', 'company'], how: 'connection', providers: ['google', 'microsoft'] },
  { key: 'whatsapp', name: 'Reenviar desde WhatsApp', spaces: ['personal'], how: 'screen' },
  {
    key: 'compartir',
    name: 'Compartir desde cualquier app',
    spaces: ['personal', 'company'],
    how: 'steps',
    platform: 'ios',
    steps: [
      'En cualquier app (Fotos, Safari, Mail…), toca el botón de compartir.',
      'Desliza la fila de apps hasta el final y toca «Más».',
      'Pulsa «Editar», busca Ghostaff y añádelo a favoritos para tenerlo a mano.',
    ],
  },
  { key: 'preguntas', name: 'Que Dirección te pregunte', spaces: ['personal'], how: 'screen' },
];

export const isWayKey = (v: unknown): v is WayKey => typeof v === 'string' && (WAY_KEYS as readonly string[]).includes(v);

export function wayOf(key: WayKey): WayIn {
  return WAYS_IN.find((w) => w.key === key)!;
}

/** How a person answered a proposal: they went for it, said no (never proposed again), or did it (steps). */
export const WAY_ANSWERS = ['yes', 'no', 'done'] as const;
export type WayAnswer = (typeof WAY_ANSWERS)[number];

/** One way's proposal in a space. */
export interface WayInRow {
  way: WayKey;
  offeredAt: string;
  answer: WayAnswer | null;
}

/** What shows a way is already in place, whatever was answered. */
export interface WayFacts {
  /** The providers of the space's working connections. */
  providers: readonly string[];
  /** The person has their WhatsApp linked to Ghostaff. */
  whatsapp: boolean;
  /** The person has one of Dirección's questions on. */
  checkIn: boolean;
}

/** Whether the way is in place: its connection or thing exists, or the person said they did its steps. */
export function wayDone(way: WayIn, facts: WayFacts, answer: WayAnswer | null): boolean {
  if (answer === 'done') return true;
  if (way.how === 'connection') return (way.providers ?? []).some((p) => facts.providers.includes(p));
  if (way.key === 'whatsapp') return facts.whatsapp;
  if (way.key === 'preguntas') return facts.checkIn;
  return false;
}
