import { type CatalogueConnector, CONNECTORS, type KeyRow, secretLabelFromName } from '@ghostaff/shared';
import { EngineError } from '@ghostaff/shared/services';

// Words for Conexiones › Claves (docs/plans/ongoing/secrets-from-the-app.md).

/** «Correo», «Correo y Finanzas», «Correo, Finanzas y Productor». */
export function namesList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/** Why the engine did not store, replace, decide or remove a key, in plain Spanish. */
export function keyErrorMessage(e: unknown): string {
  const code = e instanceof EngineError ? e.code : 'failed';
  switch (code) {
    case 'unreachable':
      return 'No hay conexión. Comprueba tu internet y prueba otra vez.';
    case 'value_too_short':
      return 'Es demasiado corta: tiene que tener al menos 8 caracteres.';
    case 'value_too_long':
      return 'Es demasiado larga para una clave.';
    case 'value_nul':
      return 'Tiene un carácter que no se puede guardar. Cópiala otra vez.';
    case 'bad_label':
      return 'Ponle un nombre de hasta 80 caracteres.';
    case 'bad_name':
      return 'Ponle un nombre con alguna letra o número.';
    case 'exists':
      return 'Ya hay una clave con ese nombre. Ábrela para cambiarla, o ponle otro nombre.';
    case 'not_found':
      return 'Esta clave ya no existe. Actualiza la pantalla.';
    case 'not_owner':
      return 'Solo quien es propietario puede hacerlo.';
    case 'not_member':
      return 'No formas parte de esta empresa.';
    case 'nothing_pending':
    case 'conflict':
      return 'Alguien la cambió mientras tanto. Mira cómo está ahora.';
    case 'key_refused':
      return 'El servicio dice que esta clave no es válida. Cópiala otra vez desde su web y vuelve a probar.';
    case 'gone':
      return 'El valor que esperaba ya no está guardado. Hay que volver a guardarlo.';
    default:
      return 'No hemos podido hacerlo. Prueba otra vez.';
  }
}

/** Lowercase words without accents: «API de Notión» → «api de notion». */
const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(' ');

/** Makers whose name is also an everyday word («Correo», «Banco», «Close», «Make»): a key that says one names no maker. */
const EVERYDAY = new Set(['correo', 'close', 'make', 'square', 'gamma', 'linear', 'tally', 'monday com', 'analytics', 'banco']);

/** The catalogue's makers by their name in words, the longest first: «google search console» is found before «google». */
const MAKERS = (CONNECTORS as readonly CatalogueConnector[])
  .map((c) => ({ id: c.id, name: words(c.name) }))
  .filter((c) => c.name && !EVERYDAY.has(c.name))
  .sort((a, b) => b.name.length - a.name.length);

/**
 * Which maker a key is for, for its logo: the one it was stored with, else a catalogue maker its label or name
 * names as whole words («Clave de Stripe», `stripe-api-key`), else null for a generic key. Keys stored from the
 * app carry no maker, so without this nearly every key showed the plain key.
 */
export function keyMaker(maker: string | null, ...texts: string[]): string | null {
  if (maker) return maker;
  for (const text of texts) {
    const said = ` ${words(text)} `;
    const found = MAKERS.find((m) => said.includes(` ${m.name} `));
    if (found) return found.id;
  }
  return null;
}

/** A key on Empresa › Herramientas: the service it is for, when we know it, which places it among the tools. */
export interface ServiceKey {
  row: KeyRow;
  service: string;
}

/**
 * The organisation's keys split for Herramientas: those whose maker we know (stored with it, or named in their
 * label or name) go among the tools by that maker's name; the rest are «Otras claves», in keyRows' order.
 */
export function keysByService(rows: readonly KeyRow[]): { known: ServiceKey[]; other: KeyRow[] } {
  const known: ServiceKey[] = [];
  const other: KeyRow[] = [];
  for (const row of rows) {
    const maker = keyMaker(row.secret?.maker ?? null, row.secret?.label ?? secretLabelFromName(row.name), row.name);
    const connector = maker ? (CONNECTORS as readonly CatalogueConnector[]).find((c) => c.id === maker) : undefined;
    if (connector) known.push({ row, service: connector.name });
    else other.push(row);
  }
  return { known, other };
}
