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
 * What a launch waits for before the person's screens: the code starting, the headings' font, the stored session,
 * their profile, their organisations and, for an owner, the connections the way in looks at. `other` is time spent
 * outside all of them.
 */
export const LAUNCH_STEPS = ['start', 'fonts', 'session', 'profile', 'organizations', 'connections', 'other'] as const;
export type LaunchStep = (typeof LAUNCH_STEPS)[number];

/** What the app was opened on. `web` is any browser, a phone's too. */
export const USAGE_PLATFORMS = ['ios', 'android', 'web'] as const;
export type UsagePlatform = (typeof USAGE_PLATFORMS)[number];

/** What kind of error made a screen fail to draw (crashReport). */
export const CRASH_ERRORS = ['type_error', 'reference_error', 'range_error', 'syntax_error', 'render_loop', 'error', 'other'] as const;
export type CrashError = (typeof CRASH_ERRORS)[number];

/**
 * An attribute whose value the app derives itself (crashReport), rather than one picked from a list: still a short
 * lowercase identifier the database checks, never what anyone wrote.
 */
const DERIVED: readonly string[] = [];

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
  /**
   * The app opened on a signed-in person's screens, this long after it started. Since 2026-12-23, also the step that
   * took longest and how long that one took; an app from before sends only `wait`. Since 2026-12-25, also what it was
   * opened on.
   */
  app_opened: { wait: USAGE_WAITS, step: LAUNCH_STEPS, step_wait: USAGE_WAITS, platform: USAGE_PLATFORMS },
  /**
   * Since 2026-12-20. A screen failed to draw and showed «Algo ha fallado» (CrashScreen): where, what kind of error,
   * its first line as a redacted slug and a code of that line, the one shown on the screen (crashReport).
   */
  screen_crashed: { screen: [...USAGE_SCREENS, 'other'], error: CRASH_ERRORS, message: DERIVED, code: DERIVED },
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
  // Where something shared from another app goes is the way into that chat (share-sheet.md, Android).
  [/^\/compartir$/, 'chat'],
  // A chat's info and its background are part of that chat.
  [/^\/(info|fondo)$/, 'chat'],
  [/^\/conversacion\//, 'conversacion'],
  // Bringing another app's chat into General is part of it.
  [/^\/(general|importar-chat)$/, 'general'],
  [/^\/agente\/[^/]+\/ajustes$/, 'agente_ajustes'],
  // Its instructions are part of its sheet.
  [/^\/agente\/[^/]+\/instrucciones$/, 'agente_ajustes'],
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

/** What a crash records and shows: its kind, its first line made safe to keep, and a code to tell it by. */
export interface CrashReport {
  error: CrashError;
  /** The message's first line with anything that could be data dropped: quoted text, numbers, addresses, names. */
  message: string;
  /** A hash of the first line, as written: the same error gives the same code, on the screen and in the event. */
  code: string;
}

const ERROR_KINDS: Record<string, CrashError> = {
  TypeError: 'type_error',
  ReferenceError: 'reference_error',
  RangeError: 'range_error',
  SyntaxError: 'syntax_error',
  Error: 'error',
};

/** 32-bit FNV-1a: short, stable, enough to tell a handful of crashes, or two versions of a text, apart. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * A crash, as the usage data may keep it (usage-data.md: what happened, never what anyone wrote). The message keeps
 * only plain lowercase-able words: quoted text, anything with a digit, an @, a slash, a colon or a dot inside, words
 * with letters beyond a–z, and capitalised words after the first (likely a name) are dropped. The full line is in
 * the code only, as a hash.
 */
export function crashReport(e: unknown): CrashReport {
  const name = e instanceof Error ? e.name : '';
  const raw = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  const line = (raw.split('\n')[0] ?? '').trim();
  const error: CrashError = /maximum update depth/i.test(line) ? 'render_loop' : (ERROR_KINDS[name] ?? (e instanceof Error ? 'error' : 'other'));
  const words = line
    .replace(/'[^']*'|"[^"]*"|`[^`]*`|«[^»]*»|“[^”]*”|‘[^’]*’/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[(\[]+|[)\],;:!?.]+$/g, ''))
    .filter((w, i) => /^[A-Za-z]+$/.test(w) && (i === 0 || !/^[A-Z]/.test(w)))
    .map((w) => w.toLowerCase());
  // Whole words only, within the database's 40 characters.
  let slug = '';
  for (const w of words) {
    const next = slug ? `${slug}_${w}` : w;
    if (next.length > 40) break;
    slug = next;
  }
  return { error, message: slug || 'unknown', code: `e${fnv1a(`${name}: ${line}`).toString(36)}` };
}
