// An agent's collections (docs/plans/ongoing/sede-and-trays.md, decision 6): items in stages a person
// can move («Identificado», «Contactado», «Activo»). The agent keeps them in its record
// (record/collections.ts reads the file); the database's `collections` and `collection_items` hold what
// the app shows; a person's move is stored at once and written back into the file by the sync, as a
// tray's answer is. The record wins: when the agent changed an item's stage meanwhile, the move is
// dropped. Pure, no I/O.

/** One of a collection's stages, in the agent's order. */
export interface CollectionStage {
  id: string;
  name: string;
  explanation: string | null;
}

/** The last move the file records (`movido`), as Ghostaff wrote it and the agent left it. */
export interface CollectionMoved {
  /** The stage's id it came from. */
  from: string;
  by: string;
  at: string;
}

/** What an item shows, in the app's words. */
export interface CollectionItemContent {
  title: string;
  detail: string | null;
  tags: string[];
  /** One short figure («90 jugados · 1 en marcha»). */
  figure: string | null;
  link: string | null;
  /** The values a person filters by, under the keys of the collection's `filters`, and any other the agent keeps. */
  data: Record<string, string>;
  moved: CollectionMoved | null;
}

/** A person's move, while the agent's file may not have it yet. */
export interface CollectionMove {
  /** The stage in the file when it was moved. */
  from: string;
  to: string;
  byName: string | null;
  at: string;
  /** In the agent's file already. */
  writtenBack: boolean;
}

export interface CollectionItem {
  /** The row's id, what a move names. */
  id: string;
  /** The item's id in the file, stable across the agent's runs. */
  itemId: string;
  /** Where it shows: the move's stage while there is one, else the file's. */
  stage: string;
  content: CollectionItemContent;
  move: CollectionMove | null;
}

export interface Collection {
  id: string;
  orgId: string;
  agentId: string;
  /** The file's name without `.yaml`: `organizadores` for `agentes/comercial/colecciones/organizadores.yaml`. */
  name: string;
  title: string;
  explanation: string | null;
  /** Two to eight, in order. */
  stages: CollectionStage[];
  /** The keys of `data` a person can filter by. */
  filters: string[];
  /** In the file's order. */
  items: CollectionItem[];
  updatedAt: string;
}

/**
 * The plan's limits: 5 collections an agent, 1,000 items a collection, 600 KB a file, 2 to 8 stages.
 * The rest are ours: a text as long as a tray's, a few short tags, a few filters, short data.
 */
export const COLLECTION_LIMITS = {
  collections: 5,
  items: 1000,
  fileBytes: 600_000,
  minStages: 2,
  stages: 8,
  text: 600,
  tags: 10,
  tag: 40,
  filters: 6,
  data: 20,
  datum: 120,
} as const;

/** The values a filter can take in these items, sorted, each once. */
export function filterValues(items: readonly CollectionItem[], key: string): string[] {
  const seen = new Set<string>();
  for (const i of items) {
    const v = i.content.data[key];
    if (v !== undefined && v !== '') seen.add(v);
  }
  return [...seen].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Whether an item passes every filter chosen (key → value). */
export function passesFilters(item: CollectionItem, chosen: Readonly<Record<string, string>>): boolean {
  return Object.entries(chosen).every(([k, v]) => item.content.data[k] === v);
}
