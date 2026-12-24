import { render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { ShareTargetsSync } from '@/lib/share/ShareTargetsSync';

// What the iPhone's share extension may send to, told only once the person agreed to the AI getting their data
// (docs/plans/ongoing/public-release.md): it sends without opening the app.

const mockWrite = jest.fn();
jest.mock('@/lib/share/extensionDefaults', () => ({ writeShareDefaults: (...a: unknown[]) => mockWrite(...a) }));
jest.mock('@/lib/env', () => ({ shareGroup: 'group.test', supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon', engineUrl: 'https://engine' }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockList = jest.fn(async () => [{ orgId: 'o1' }]);
jest.mock('@ghostaff/shared/services', () => ({ listShareTargets: () => mockList() }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }) }));
const ORGS = [
  { id: 'o1', name: 'Órdago', kind: 'company', role: 'owner' },
  { id: 'o2', name: 'Casa', kind: 'personal', role: 'owner' },
];
let mockOrgs: object[];
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ organizations: mockOrgs }) }));
let mockConsent: { agreed: boolean; known: boolean };
jest.mock('@/lib/aiConsent', () => ({ useAiConsent: () => mockConsent }));

beforeEach(() => {
  mockWrite.mockClear();
  mockList.mockClear();
  mockOrgs = ORGS;
});
afterEach(() => jest.restoreAllMocks());

it('hands over the spaces once they agreed', async () => {
  mockConsent = { agreed: true, known: true };
  await render(<ShareTargetsSync />);
  await waitFor(() => expect(mockWrite).toHaveBeenCalledWith('group.test', 'share', expect.stringContaining('"orgId":"o1"')));
});

it('takes them back when we know they haven’t', async () => {
  mockConsent = { agreed: false, known: true };
  await render(<ShareTargetsSync />);
  expect(mockWrite.mock.calls).toEqual([['group.test', 'share', undefined]]);
});

it('leaves what is there while it isn’t known', async () => {
  mockConsent = { agreed: false, known: false };
  await render(<ShareTargetsSync />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockWrite).not.toHaveBeenCalled();
});

it('reads the spaces again only when one is added, renamed, reordered or changes kind', async () => {
  mockConsent = { agreed: true, known: true };
  const { rerender } = await render(<ShareTargetsSync />);
  expect(mockList).toHaveBeenCalledTimes(1);
  // The database's answer replaces the kept list with an equal one at every launch.
  mockOrgs = ORGS.map((o) => ({ ...o, role: 'member' }));
  await rerender(<ShareTargetsSync />);
  expect(mockList).toHaveBeenCalledTimes(1);

  const changes = [
    [ORGS[0]!, { ...ORGS[1]!, name: 'Mi casa' }],
    [ORGS[0]!, { ...ORGS[1]!, name: 'Mi casa', kind: 'company' }],
    [{ ...ORGS[1]!, name: 'Mi casa', kind: 'company' }, ORGS[0]!],
    [ORGS[0]!],
  ];
  for (const [i, orgs] of changes.entries()) {
    mockOrgs = orgs;
    await rerender(<ShareTargetsSync />);
    expect(mockList).toHaveBeenCalledTimes(i + 2);
  }
});

it.each(['android', 'web'] as const)('asks and tells nothing on %s, which has no share extension', async (os) => {
  jest.replaceProperty(Platform, 'OS', os);
  mockConsent = { agreed: true, known: true };
  const { rerender } = await render(<ShareTargetsSync />);
  mockConsent = { agreed: false, known: true };
  await rerender(<ShareTargetsSync />);
  expect(mockList).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
});
