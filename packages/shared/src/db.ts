// The database client every service takes, typed by the schema (database.types.ts, `pnpm db:types`), and the one way to
// read its rows as a service's own type. supabase-js's own ways (`.returns<T>()`, `.maybeSingle<T>()`) say nothing
// when a column was renamed or dropped: they cast the error away.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database as Generated, Json } from './database.types';

/** Whether a column or argument is json: the generator's Json, or it without its null. */
type IsJson<G> = [NonNullable<Json>] extends [G] ? true : false;

/** What an argument or a written column takes: any object where it is json (an interface is no `Json` to TypeScript), a list it won't change. */
type Given<A> = IsJson<A> extends true ? Json | object : A extends (infer E)[] ? readonly E[] : A;

/** The generator says no argument of a function is ever null; Postgres takes null in any, and many of ours mean something by it. */
type Callable<F> = F extends { Args: infer A } ? (A extends Record<PropertyKey, never> ? F : Omit<F, 'Args'> & { Args: { [K in keyof A]: Given<A[K]> | null } }) : F;

/**
 * Columns that are not null and have no default, which a trigger fills before the insert when the row doesn't name them.
 * The generator sees no default, so it makes them required on insert.
 */
type FilledByTrigger = {
  connections: 'for_agents'; // connections_place_last (20261216100000_ai_account_for_agents.sql)
};

type Insertable<I, Name> = Name extends keyof FilledByTrigger ? Omit<I, FilledByTrigger[Name]> & Partial<Pick<I, FilledByTrigger[Name] & keyof I>> : I;

type Writable<T, Name> = T extends { Insert: infer I; Update: infer U }
  ? Omit<T, 'Insert' | 'Update'> & { Insert: { [K in keyof Insertable<I, Name>]: Given<Insertable<I, Name>[K]> }; Update: { [K in keyof U]: Given<U[K]> } }
  : T;

type Public = Generated['public'];

export type Database = Omit<Generated, 'public'> & {
  public: Omit<Public, 'Functions' | 'Tables'> & {
    Functions: { [K in keyof Public['Functions']]: Callable<Public['Functions'][K]> };
    Tables: { [K in keyof Public['Tables']]: Writable<Public['Tables'][K], K> };
  };
};

export type Db = SupabaseClient<Database>;

/**
 * Why a G read from the database can't be taken as T, in words, or never: a column T has and the query doesn't read
 * (or that no longer exists), one that may be null where T says it isn't, or one of another type. T may name the few
 * texts a column holds (a check constraint the generator can't see). A json column is taken as T says, null or not:
 * nothing in the schema says what is inside.
 */
type Mismatch<G, T, At extends string> = IsJson<G> extends true
  ? never
  : [NonNullable<G>] extends [{ error: true }]
    ? `${At}: no such column or table`
    : [null] extends [G]
      ? [null] extends [T]
        ? NotNull<NonNullable<G>, NonNullable<T>, At>
        : `${At} may be null`
      : NotNull<G, NonNullable<T>, At>;

type NotNull<G, T, At extends string> = [G] extends [readonly (infer GE)[]]
  ? [T] extends [readonly (infer TE)[]]
    ? Mismatch<GE, TE, At>
    : `${At} is a list`
  : [G] extends [object]
    ? { [K in keyof T & string]-?: K extends keyof G ? Mismatch<G[K], T[K], `${At}.${K}`> : undefined extends T[K] ? never : `${At}.${K} is not read` }[keyof T & string]
    : [T] extends [G]
      ? never
      : [G] extends [T]
        ? never
        : `${At} is of another type`;

type Checked<G, T> = [Mismatch<G, T, 'row'>] extends [never] ? unknown : Mismatch<G, T, 'row'>;

/** Rows read, as T: `rowsAs<AgentRow>()(data)`. None when nothing was read. What T gets wrong fails the typecheck (Mismatch). */
export const rowsAs =
  <T>() =>
  <G>(rows: (readonly G[] & Checked<G, T>) | null): T[] =>
    (rows ?? []) as unknown as T[];

/** One row read, as T, and null where none was; checked as rowsAs. */
export const rowAs =
  <T>() =>
  <G>(row: G & Checked<NonNullable<G>, T>): T | Extract<G, null> =>
    row as unknown as T | Extract<G, null>;
