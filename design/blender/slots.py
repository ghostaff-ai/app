"""Which slot each worn part is in: head, neck or body (one part per slot is worn at once).

The slots come from public.ghost_parts, the one list of parts, as its migrations
leave it (supabase/migrations/); a part not in a migration yet takes its slot from
PART_SLOTS, e.g. PART_SLOTS=crown=head,cape=body. Used by combos.py and zones.py.
"""
import os, re

HERE = os.path.dirname(os.path.abspath(__file__))
SLOT = r"'(head|neck|body|chest)'"


def slots(parts):
    """{part: slot} for `parts`; stops the run on a part with no slot."""
    slot_of = {}
    migrations = os.path.join(HERE, '..', '..', 'supabase', 'migrations')
    for name in sorted(os.listdir(migrations)):
        sql = open(os.path.join(migrations, name)).read()
        if 'public.ghost_parts' not in sql:
            continue
        # rows inserted as ('<part>', '<slot>', ...), then slots moved by `update ... set slot = ... where part = ...`
        for part, slot in re.findall(r"\(\s*'([a-z0-9-]+)',\s*" + SLOT, sql):
            slot_of[part] = slot
        for slot, part in re.findall(r"set slot = " + SLOT + r" where part = '([a-z0-9-]+)'", sql):
            slot_of[part] = slot
    slot_of.update(kv.split('=') for kv in os.environ.get('PART_SLOTS', '').split(',') if kv)
    unknown = [p for p in parts if p not in slot_of]
    if unknown:
        raise SystemExit(f'no slot for {unknown}: give it in PART_SLOTS (crown=head)')
    return {p: slot_of[p] for p in parts}
