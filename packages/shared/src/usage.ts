// Usage data (docs/plans/ongoing/usage-data.md): what people do in the app, never what they
// write. This catalog is the only list of what may be recorded. The database takes only short
// lowercase identifiers (`track_event`), so free text can't get in by mistake, and this list
// decides which identifiers the app sends.

/** Every screen the app counts a visit to. The key is what reaches BigQuery. */
export const USAGE_SCREENS = [
  'equipo',
  'decisiones',
  /** Plan, the tab, and its pages (roadmap.md), since 2026-12-18. */
  'plan',
  'plan_tarea',
  'plan_propuestas',
  'plan_nueva',
  'plan_hito',
  'plan_trello',
  'empresa',
  'empresa_conexiones',
  'empresa_memoria',
  'empresa_registro',
  'empresa_externos',
  'empresa_cuenta',
  'notificaciones',
  'decision',
  'chat',
  'conversacion',
  'general',
  'agente',
  'agente_ajustes',
  /** How its ghost looks (ghost-creator.md), since 2026-12-20. */
  'agente_aspecto',
  'agente_memoria',
  'archivos',
  'memoria',
  'cerebro_notas',
  'cerebro_archivos',
  'nuevo_agente',
  'tareas_programadas',
  'organizaciones',
  'invitar',
  'conectar_ia',
  'guia',
  'acceso',
  'responsable',
  'horario',
  'autonomia',
  'herramientas',
  /** A programme of Escuchar (escuchar.md), since 2026-12-18. */
  'programa',
  /** The agent's browser, live, taken over from the phone (browser-live-view.md), since 2026-12-20. */
  'navegador',
] as const;
export type UsageScreen = (typeof USAGE_SCREENS)[number];

/**
 * How long a person waited for something to show (app-speed.md, step 3), in steps a person feels rather than in
 * milliseconds: at once, a moment, noticeable, slow, too slow. `left` is going away before it showed.
 */
export const USAGE_WAITS = ['under_300ms', 'under_1s', 'under_3s', 'under_10s', 'over_10s', 'left'] as const;
export type UsageWait = (typeof USAGE_WAITS)[number];

/** The step a wait of `ms` milliseconds falls in. */
export function waitOf(ms: number): Exclude<UsageWait, 'left'> {
  return ms < 300 ? 'under_300ms' : ms < 1000 ? 'under_1s' : ms < 3000 ? 'under_3s' : ms < 10_000 ? 'under_10s' : 'over_10s';
}

/**
 * Every event the app may record, with the attributes each carries and the values each may take, and since when it is
 * counted: before that day there is no data, which is not the same as nobody doing it. The database takes a `*_viewed`
 * once a minute for the same person and values, and every other event each time.
 */
export const USAGE_EVENTS = {
  /** Since 2026-12-09. */
  screen_viewed: { screen: USAGE_SCREENS },
  /** The four about widgets, since 2026-12-18. An agent's widgets came on screen: swiped to on a phone, beside the chat on a desktop. */
  widgets_viewed: { place: ['phone', 'desktop'] },
  /** A widget an agent proposed was answered, wherever it was. */
  widget_answered: { answer: ['add', 'decline'] },
  /** An agent was asked for a new widget, or for a change to one. */
  widget_asked: { what: ['create', 'change'] },
  /** A widget was put away, or brought back. */
  widget_moved: { move: ['archive', 'restore'] },
  /** Since 2026-12-19. A widget's look changed, the widgets reordered, or one reset to its agent's look (widget-look.md). */
  widget_edited: { what: ['look', 'order', 'reset'] },
  /** Since 2026-12-18. A choice in Equipo's filters (agents-under-agents.md, decision 11): which pills earn the row. */
  team_filtered: { filter: ['mine', 'all', 'waiting', 'working', 'unread', 'failing', 'quiet', 'person', 'area', 'clear'] },
  /**
   * The two about speed, since 2026-12-18 (app-speed.md, step 3). A screen showed its spinner, for this long; a
   * screen that showed what it had at once records nothing, so the share of its visits that waited is this over
   * `screen_viewed`.
   */
  screen_waited: { screen: USAGE_SCREENS, wait: USAGE_WAITS },
  /** The app opened on a signed-in person's screens, this long after it started. */
  app_opened: { wait: USAGE_WAITS },
} as const satisfies Record<string, Record<string, readonly string[]>>;
export type UsageEvent = keyof typeof USAGE_EVENTS;
/** The attributes an event carries. */
export type UsageAttrs<E extends UsageEvent> = { [K in keyof (typeof USAGE_EVENTS)[E]]: (typeof USAGE_EVENTS)[E][K] extends readonly (infer V)[] ? V : never };

// The first matching rule wins, so longer paths come before their prefixes. Ids in a path
// (`/chat/<agent>`) never reach the event: only the screen's key does.
const SCREEN_RULES: [RegExp, UsageScreen][] = [
  [/^\/$/, 'equipo'],
  [/^\/decisiones$/, 'decisiones'],
  [/^\/plan$/, 'plan'],
  [/^\/plan\/tarea\//, 'plan_tarea'],
  [/^\/plan\/propuestas$/, 'plan_propuestas'],
  [/^\/plan\/nueva$/, 'plan_nueva'],
  [/^\/plan\/hito$/, 'plan_hito'],
  [/^\/plan\/trello$/, 'plan_trello'],
  [/^\/empresa\/conexiones(\/|$)/, 'empresa_conexiones'],
  [/^\/empresa\/claves-lectura$/, 'empresa_conexiones'],
  [/^\/empresa\/memoria$/, 'empresa_memoria'],
  [/^\/empresa\/registro$/, 'empresa_registro'],
  [/^\/empresa\/externos(\/|$)/, 'empresa_externos'],
  [/^\/empresa\/cuenta$/, 'empresa_cuenta'],
  [/^\/empresa\/notificaciones(\/|$)/, 'notificaciones'],
  [/^\/empresa(\/|$)/, 'empresa'],
  [/^\/decision\//, 'decision'],
  [/^\/bandeja\//, 'decision'],
  [/^\/programa\//, 'programa'],
  [/^\/chat\//, 'chat'],
  // A chat's info is part of that chat.
  [/^\/info$/, 'chat'],
  [/^\/conversacion\//, 'conversacion'],
  // Bringing another app's chat into General is part of it.
  [/^\/(general|importar-chat)$/, 'general'],
  [/^\/agente\/[^/]+\/ajustes$/, 'agente_ajustes'],
  [/^\/agente\/[^/]+\/aspecto$/, 'agente_aspecto'],
  [/^\/agente\/[^/]+\/memoria(\/|$)/, 'agente_memoria'],
  [/^\/agente\/[^/]+\/notificaciones$/, 'notificaciones'],
  [/^\/agente\/[^/]+$/, 'agente'],
  [/^\/archivos$/, 'archivos'],
  [/^\/memoria\//, 'memoria'],
  [/^\/cerebro\/notas$/, 'cerebro_notas'],
  [/^\/cerebro\/archivos?(\/|$)/, 'cerebro_archivos'],
  [/^\/nuevo-agente$/, 'nuevo_agente'],
  [/^\/tareas?-programadas?(\/|$)/, 'tareas_programadas'],
  [/^\/organizaciones$/, 'organizaciones'],
  [/^\/invitar$/, 'invitar'],
  [/^\/conectar-ia(\/|$)/, 'conectar_ia'],
  [/^\/guia\//, 'guia'],
  [/^\/acceso\//, 'acceso'],
  [/^\/responsable\//, 'responsable'],
  // Who is under an agent is the other side of who it answers to.
  [/^\/a-su-cargo\//, 'responsable'],
  [/^\/horario\//, 'horario'],
  [/^\/autonomia\//, 'autonomia'],
  [/^\/herramientas\//, 'herramientas'],
  [/^\/navegador\//, 'navegador'],
];

/** The counted screen an app path is, or null for one that isn't counted (sign-in, onboarding). */
export function usageScreenOf(pathname: string): UsageScreen | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  for (const [rule, screen] of SCREEN_RULES) if (rule.test(path)) return screen;
  return null;
}
