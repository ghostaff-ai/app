import type { KeyRow, OrgSecret } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import { KeyListRow } from '@/components/connections/ConnectionsList';

// One key in Conexiones › Claves: what its row says of it (secrets-from-the-app.md).

const row = (name: string, secret: Partial<OrgSecret> | null): KeyRow => ({
  name,
  secret: secret && ({ id: 'k', orgId: 'o1', name, label: name, maker: null, storedByName: 'Ana', storedAt: 'x', lastUsedAt: null, status: 'ok', pendingByName: null, pendingAt: null, ...secret } as OrgSecret),
  agents: [],
});

it.each([
  ['a key agents cannot use yet, stored', row('banco', {}), 'Aún no se usa'],
  ['one agents cannot use yet, not stored', row('banco', null), 'Aún no se usa'],
  ['one that waits for an owner, whatever it is', row('banco', { storedAt: null, pendingAt: 'x' }), 'Por aprobar'],
  ['a missing one', row('meta-token', null), 'Falta'],
  ['one a run found empty', row('meta-token', { status: 'missing' }), 'Revisar'],
])('flags %s', async (_, r, flag) => {
  await render(<KeyListRow row={r} chevron onPress={() => {}} />);
  expect(screen.getByText(flag)).toBeOnTheScreen();
});

it('flags nothing on a key that works', async () => {
  await render(<KeyListRow row={row('meta-token', {})} chevron onPress={() => {}} />);
  expect(screen.queryByText(/Aún no se usa|Falta|Revisar|Por aprobar/)).toBeNull();
});
