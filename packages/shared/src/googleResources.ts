// What an organisation's agents need in its Google Cloud (docs/plans/ongoing/customer-cloud-access.md, decision 8): how a
// resource is written, what an agent needs it for, and the command that grants it. Ghostaff never grants: the customer runs it.

/** To launch queries (a project), to read, or to read and write. */
export const GOOGLE_NEEDS = ['query', 'read', 'write'] as const;
export type GoogleNeed = (typeof GOOGLE_NEEDS)[number];

/** What Google said when asked as the account the agent uses: nothing, no such thing, or how far it gets. */
export const GOOGLE_ACCESS_FOUND = ['none', 'missing', 'query', 'read', 'write'] as const;
export type GoogleAccessFound = (typeof GOOGLE_ACCESS_FOUND)[number];

export type GoogleResourceKind = 'project' | 'dataset' | 'table' | 'bucket';

export interface ParsedGoogleResource {
  kind: GoogleResourceKind;
  /** As it is kept and shown: `project`, `project.dataset`, `project.dataset.table`, `gs://bucket`. */
  resource: string;
  project: string | null;
  dataset: string | null;
  table: string | null;
  bucket: string | null;
}

export interface GoogleResource {
  id: string;
  /** The agent that needs it; null when an owner added it for none in particular. */
  agentId: string | null;
  resource: string;
  needs: GoogleNeed;
  why: string | null;
  /** The agent asked for it itself. */
  byAgent: boolean;
  /** Null before the first check. */
  access: GoogleAccessFound | null;
  checkedAt: string | null;
}

export const GOOGLE_PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const DATASET = /^[A-Za-z0-9_]{1,1024}$/;
const TABLE = /^[A-Za-z0-9_-]{1,1024}$/;
const BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

/** Reads a resource as people and agents write it (`bq`'s `project:dataset`, backticks, a trailing slash); null when it is none. */
export function parseGoogleResource(raw: string): ParsedGoogleResource | null {
  const text = raw.trim().replace(/^`|`$/g, '');
  const none = { project: null, dataset: null, table: null, bucket: null };
  if (/^gs:\/\//i.test(text)) {
    const bucket = text.slice(5).replace(/\/+$/, '');
    return BUCKET.test(bucket) ? { ...none, kind: 'bucket', resource: `gs://${bucket}`, bucket } : null;
  }
  const [project, dataset, table, ...rest] = text.replace(':', '.').split('.');
  if (rest.length || text.length > 400 || !project || !GOOGLE_PROJECT.test(project)) return null;
  if (dataset === undefined) return { ...none, kind: 'project', resource: project, project };
  if (!DATASET.test(dataset)) return null;
  if (table === undefined) return { ...none, kind: 'dataset', resource: `${project}.${dataset}`, project, dataset };
  return TABLE.test(table) ? { ...none, kind: 'table', resource: `${project}.${dataset}.${table}`, project, dataset, table } : null;
}

export const GOOGLE_KIND_NAMES: Record<GoogleResourceKind, string> = {
  project: 'Proyecto',
  dataset: 'Conjunto de datos de BigQuery',
  table: 'Tabla de BigQuery',
  bucket: 'Bucket',
};

export const GOOGLE_NEED_WORDS: Record<GoogleNeed, string> = { query: 'lanzar consultas', read: 'leer', write: 'leer y escribir' };

/** Whether what was found is enough for what it is needed for. */
export function googleAccessEnough(needs: GoogleNeed, found: GoogleAccessFound | null): boolean {
  return found === needs || (needs === 'read' && found === 'write');
}

/** What the last check found, for people. */
export function googleAccessWords(needs: GoogleNeed, found: GoogleAccessFound | null): string {
  if (found === null) return 'Sin comprobar';
  if (found === 'missing') return 'No existe con ese nombre';
  if (found === 'none') return 'Sin acceso';
  if (found === 'query') return 'Puede lanzar consultas';
  if (found === 'write') return 'Puede leer y escribir';
  return needs === 'write' ? 'Puede leer, le falta escribir' : 'Puede leer';
}

/** The role that gives exactly what is needed, by Google's name. */
export function googleRole(kind: GoogleResourceKind, needs: GoogleNeed): string {
  if (kind === 'project') return 'roles/bigquery.jobUser';
  if (kind === 'bucket') return needs === 'write' ? 'roles/storage.objectUser' : 'roles/storage.objectViewer';
  return needs === 'write' ? 'roles/bigquery.dataEditor' : 'roles/bigquery.dataViewer';
}

/** The command an owner runs in Cloud Shell to grant it to `account`. A query needs a project to run in: the resource's own. */
export function googleGrantCommand(resource: string, needs: GoogleNeed, account: string): string | null {
  const r = parseGoogleResource(resource);
  if (!r) return null;
  const role = googleRole(r.kind, needs);
  const member = `serviceAccount:${account}`;
  if (r.kind === 'project') return `gcloud projects add-iam-policy-binding ${r.project} --member='${member}' --role='${role}' --condition=None`;
  if (r.kind === 'bucket') return `gcloud storage buckets add-iam-policy-binding ${r.resource} --member='${member}' --role='${role}'`;
  const on = r.kind === 'table' ? 'TABLE' : 'SCHEMA';
  return `bq query --project_id=${r.project} --use_legacy_sql=false 'GRANT \`${role}\` ON ${on} \`${r.resource}\` TO "${member}"'`;
}
