"""Put a part's glb into the creator review page, as that part's version.

    python3 design/blender/page_part.py <page dir> <part> <part.glb> [--label Preview] [--add] [--now]

The review page (a Claude artifact, built in <page dir>) dresses the light ghost with
each part. Its files: index.html; versions.json, {part: [{key, label, now, kb}], base:
{key, kb}}; and m/<key>.js, the glb in base64 as window.GLB[key]. The key is
w-<part>-<the glb's sha256, first 6>, so a changed glb is a new file the browser can't
have cached.

By default the glb replaces the part's current version ("now"), keeping its label
unless --label gives one. --add puts it beside the others instead, as a version to
compare (the page shows a part's versions as chips when it has more than one); with
--now it becomes the one the page shows first. Prints the files to publish and the
ones to remove (`publish_files` with mode patch: the changed files, and the replaced
m/*.js in `remove`).
"""
import argparse, base64, hashlib, json, os

ap = argparse.ArgumentParser()
ap.add_argument('page')
ap.add_argument('part')
ap.add_argument('glb')
ap.add_argument('--label')
ap.add_argument('--add', action='store_true')
ap.add_argument('--now', action='store_true')
a = ap.parse_args()

data = open(a.glb, 'rb').read()
key = f'w-{a.part}-{hashlib.sha256(data).hexdigest()[:6]}'
vpath = os.path.join(a.page, 'versions.json')
vs = json.load(open(vpath))
if a.part not in vs:
    raise SystemExit(f'{a.part} is not on the page (versions.json has {sorted(k for k in vs if isinstance(vs[k], list))})')
mine = vs[a.part]
entry = {'key': key, 'label': a.label, 'kb': len(data) // 1024}
removed = []
same = [v for v in mine if v['key'] == key]
if same:   # the same glb again: only its label or place changes
    entry = same[0]
    entry['label'] = a.label or entry['label']
elif a.add:
    if not a.label:
        raise SystemExit('--add needs a --label, to tell the versions apart')
    mine.append(entry)
    entry['now'] = False
else:
    old = next(v for v in mine if v.get('now'))
    removed.append(old['key'])
    entry['label'] = a.label or old['label']
    entry['now'] = True
    mine[mine.index(old)] = entry
if a.now or not any(v.get('now') for v in mine):
    for v in mine:
        v['now'] = v is entry
# a file another version still uses stays
removed = [k for k in removed if not any(v['key'] == k for p in vs.values() if isinstance(p, list) for v in p)]
os.makedirs(os.path.join(a.page, 'm'), exist_ok=True)
with open(os.path.join(a.page, 'm', key + '.js'), 'w') as f:
    f.write(f"window.GLB=window.GLB||{{}};window.GLB['{key}']='{base64.b64encode(data).decode()}';")
for k in removed:
    os.remove(os.path.join(a.page, 'm', k + '.js'))
json.dump(vs, open(vpath, 'w'), indent=1, ensure_ascii=False)
print('PUBLISH', 'versions.json', f'm/{key}.js')
print('REMOVE', *[f'm/{k}.js' for k in removed])
print('VERSIONS', a.part, ', '.join(f"{v['label']}{' (shown first)' if v.get('now') else ''}" for v in mine))
