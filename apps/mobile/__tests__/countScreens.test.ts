// Every screen of the signed-in app is either counted or deliberately not (usage-data.md):
// a new route that matches no rule would silently go uncounted.
import { usageScreenOf } from '@ghostaff/shared';
import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

const APP = join(__dirname, '..', 'app', '(app)');
// The way in, counted by the tables it writes, not as visits.
const NOT_COUNTED = new Set(['/bienvenida', '/cuenta-cerrada', '/datos-ia', '/borrar-cuenta', '/personas', '/persona/x', '/espacio-cerrado', '/empezar', '/crear-empresa', '/unirme']);

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routes(full);
    if (!name.endsWith('.tsx') || name.startsWith('_')) return [];
    const path = relative(APP, full)
      .replace(/\.tsx$/, '')
      .split('/')
      .filter((s) => !/^\(.*\)$/.test(s))
      .map((s) => (s.startsWith('[') ? 'x' : s))
      .filter((s, i, all) => !(s === 'index' && i === all.length - 1));
    return ['/' + path.join('/')];
  });
}

it('every signed-in route is a counted screen, or on the way in', () => {
  const missing = routes(APP).filter((p) => !NOT_COUNTED.has(p) && usageScreenOf(p) === null);
  expect(missing).toEqual([]);
});
