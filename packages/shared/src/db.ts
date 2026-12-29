// The database client every service takes, typed by the schema (database.types.ts, `pnpm db:types`), and the one way to
// read its rows as a service's own type. supabase-js's own ways (`.returns<T>()`, `.maybeSingle<T>()`) say nothing
// when a column was renamed or dropped: they cast the error away.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database as Generated, Json } from './database.types';

type Mutable<T> = T extends (infer E)[] ? readonly E[] : T;

/** The generator says no argument of a function is ever null; Postgres takes null in any, and many of ours mean something by it. */
type NullableArgs<F> = F extends { Args: infer A } ? (A extends Record<PropertyKey, never> ? F : Omit<F, 'Args'> & { Args: { [K in keyof A]: Mutable<A[K]> | null } }) : F;

export type Database = Omit<Generated, 'public'> & {
  public: Omit<Generated['public'], 'Functions'> & {
    Functions: { [K in keyof Generated['public']['Functions']]: NullableArgs<Generated['public']['Functions'][K]> };
  };
};

export type Db = SupabaseClient<Database>;

/**
 * Why a G read from the database can't be taken as T, in words, or never: a column T has and the query doesn't read
 * (or that no longer exists), one that may be null where T says it isn't, or one of another type. T may name the few
 * texts a column holds (a check constraint the generator can't see). A json column is taken as T says, null or not:
 * nothing in the schema says what is inside.
 */
type Mismatch<G, T, At extends string> = [Json] extends [G]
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
