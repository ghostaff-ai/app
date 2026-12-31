-- When a person says they were awake in a night their band has as sleep
-- (docs/plans/ongoing/wearables.md, Training): kept beside the band's own
-- records, which stay as they came, so every later sync works the night out
-- with it.

alter table health.records drop constraint records_kind_check;
alter table health.records add constraint records_kind_check
  check (kind in ('cycle', 'recovery', 'sleep', 'workout', 'body', 'sample', 'rr', 'device', 'awake'));
