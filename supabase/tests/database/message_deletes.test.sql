-- Deleting a message looks up what points at it by an index, not by reading the table (20261225400000_message_deletes.sql).
begin;
select plan(3);

create function pg_temp.looked_up(tbl regclass, col text) returns boolean language sql as $$
  select exists (
    select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where i.indrelid = tbl and a.attname = col
      and (i.indpred is null or pg_get_expr(i.indpred, i.indrelid) = format('(%I IS NOT NULL)', col)))
$$;
select ok(pg_temp.looked_up('public.agent_runs', 'message_id'), 'the runs that answered it');
select ok(pg_temp.looked_up('public.agent_runs', 'asked_message'), 'the runs it asked for');
select ok(pg_temp.looked_up('public.decisions', 'origin_message'), 'the decisions it brought');

select * from finish();
rollback;
