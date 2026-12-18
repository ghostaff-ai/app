import { usePathname } from 'expo-router';
import { Platform, useWindowDimensions } from 'react-native';

// The app on a computer (docs/plans/ongoing/desktop-web.md): same screens and
// brand, a desktop structure (a sidebar instead of the four tabs; Equipo as
// the Sede, an agent's desk with its chat beside it, Conexiones with its list
// beside the open item: sede-and-trays.md) from this width up. Only on the web:
// a tablet in landscape keeps the phone's tab bar.

export const DESKTOP_MIN_WIDTH = 1024;

/** The widest a screen's content grows on a desktop, so lines stay readable. */
export const DESKTOP_CONTENT_MAX_WIDTH = 1120;

export const isDesktopWidth = (os: string, width: number) => os === 'web' && width >= DESKTOP_MIN_WIDTH;

export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  return isDesktopWidth(Platform.OS, width);
}

/** A page that is one thing to read and act on (a connection): a phone's measure, centred. */
export const DESKTOP_PAGE = { maxWidth: 640, width: '100%', alignSelf: 'center' } as const;

/** A folded column on a desktop: a strip with its name that opens it again (resizable-panes.md). */
export const FOLDED_PANE_WIDTH = 28;

/**
 * An agent's desk and its chat side by side (sede-and-trays.md, decision 2),
 * which drag wider and fold (resizable-panes.md). The chat is the wider one. Sizes in pixels unless a
 * string says otherwise; the browser remembers the layout under `storageId`.
 */
export const DESK_PANES = {
  // «desk2» since the chat became the wider of the two (2026-12-17): a layout remembered before starts again.
  storageId: 'ghostaff.layout.desk2',
  desk: { id: 'desk', minSize: 320 },
  chat: { id: 'chat', defaultSize: '55%', minSize: 360 },
} as const;

/**
 * Conexiones' list beside the page it opened (desktop-web.md, decision 5),
 * which drags wider and folds (resizable-panes.md). `page` is the stack beside
 * it, a pane even where there is no list, so it never remounts when one comes.
 */
export const LIST_PANES = {
  storageId: 'ghostaff.layout.list',
  list: { id: 'connections', defaultSize: 340, minSize: 260, maxSize: 480 },
  page: { id: 'page', minSize: 400 },
} as const;

/** The sidebar's entries: the four tabs. Each opens the tree under it, and only the one you are in. */
export type DesktopNav = 'equipo' | 'decisiones' | 'plan' | 'empresa';

/**
 * Empresa's sections, in its page's order (empresa-sections.md): the page's
 * tabs and the sidebar's tree under Empresa, one list for both. `slug` is the
 * page's `?seccion=`, so the sidebar can open one.
 */
export const EMPRESA_SECTIONS = [
  { id: 'memory', slug: 'cerebro', label: 'Cerebro' },
  { id: 'ai', slug: 'ia', label: 'IA' },
  { id: 'tools', slug: 'herramientas', label: 'Herramientas' },
  { id: 'people', slug: 'personas', label: 'Personas' },
] as const;

export type EmpresaSection = (typeof EMPRESA_SECTIONS)[number]['id'];

/** The section a `?seccion=` names; the first one for none or an unknown one. */
export const empresaSectionOf = (slug: string | string[] | undefined): EmpresaSection =>
  EMPRESA_SECTIONS.find((s) => s.slug === slug)?.id ?? 'memory';

/** A list that stays beside the item it opened. */
export type DesktopList = 'connections';

/** Where the list's own screen is: what shows when nothing in it is open. */
export const LIST_HOME: Record<DesktopList, string> = { connections: '/empresa/conexiones' };

// An agent's chat and every page about the agent, under Equipo. Equipo itself
// is the Sede, every agent's card in a grid, and an agent opens as its desk
// (its page and its chat side by side, sede-and-trays.md, decision 2), so no
// list stands beside them. `conversacion` is an old link to a chat by its
// thread, which opens the agent's (group-chat-per-agent.md); `general` is the
// people's chat.
const TEAM_DETAILS = new Set(['chat', 'conversacion', 'agente', 'acceso', 'herramientas', 'tareas-programadas', 'tarea-programada']);
// Equipo's, but a wide page of its own: creating an agent with the main agent (agent-builder.md).
// And bringing another app's chat into General (chat-import.md).
const TEAM_PAGES = new Set(['nuevo-agente', 'importar-chat']);
// Empresa's pages, by the section of its page they open from.
const EMPRESA_PAGES = new Map<string, EmpresaSection>([
  ['memoria', 'memory'],
  ['registro', 'memory'],
  ['externos', 'memory'],
  ['editar', 'memory'],
  ['preguntas', 'memory'],
  ['claves-lectura', 'tools'],
]);

/**
 * Where a path is: the sidebar entry it is under, and `sub`, the entry of that
 * entry's tree (an agent's id in Equipo, a tray's in Decisiones, a section of
 * Empresa); which list (if any) stands beside it, and `open`, the id in the
 * path of the item open beside the list: an agent in Equipo, a connector in
 * Conexiones. `seccion` is the Empresa page's own `?seccion=`.
 */
export function desktopSection(
  path: string,
  seccion?: string | string[],
): { nav: DesktopNav | null; sub: string | null; list: DesktopList | null; open: string | null } {
  const [first, second, third] = path.split('/').filter(Boolean);
  const at = (nav: DesktopNav | null, sub: string | null = null, list: DesktopList | null = null, open: string | null = null) => ({ nav, sub, list, open });
  if (!first) return at('equipo');
  if (first === 'general') return at('equipo', 'general', null, 'general');
  if (TEAM_DETAILS.has(first)) return at('equipo', second ?? null, null, second ?? null);
  if (TEAM_PAGES.has(first)) return at('equipo');
  if (first === 'decisiones' || first === 'decision') return at('decisiones');
  if (first === 'bandeja') return at('decisiones', second ?? null);
  // A programme of Escuchar (escuchar.md) sits under Decisiones, as the trays do.
  if (first === 'programa') return at('decisiones', second ?? null);
  // A task, the proposals, a milestone, Trello (roadmap.md): Plan's own pages.
  if (first === 'plan') return at('plan');
  // A file of the memory opens from the memory's list or from a reply's link (business-brain.md);
  // Cerebro's notes and the whole record open from its home (agent-memory.md decision 10).
  if (first === 'memoria' || first === 'archivos' || first === 'cerebro') return at('empresa', 'memory');
  if (first === 'invitar') return at('empresa', 'people');
  if (first === 'empresa') {
    if (!second) return at('empresa', empresaSectionOf(seccion));
    if (second === 'conexiones') {
      const sub = third === 'ia' ? 'ai' : 'tools';
      // «Añadir conexión» is the whole catalogue, a page of its own.
      if (third === 'anadir') return at('empresa', sub);
      return at('empresa', sub, 'connections', third ?? null);
    }
    // «Tu cuenta» and its notifications are no section's.
    return at('empresa', EMPRESA_PAGES.get(second) ?? null);
  }
  return at(null);
}

/**
 * Whether opening an item of a list takes the open item's place. On a
 * desktop, with the list beside it, a second item replaces the first instead
 * of piling up behind it: the list is the way back. On a phone, it is a push,
 * as everywhere.
 */
export function useReplacesBeside(): boolean {
  const desktop = useIsDesktop();
  const path = usePathname();
  const { list } = desktopSection(path);
  return desktop && !!list && path !== LIST_HOME[list];
}
