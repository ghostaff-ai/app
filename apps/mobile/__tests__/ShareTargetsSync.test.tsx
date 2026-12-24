import { render, waitFor } from '@testing-library/react-native';
import { ShareTargetsSync } from '@/lib/share/ShareTargetsSync';

// What the iPhone's share extension may send to, told only once the person agreed to the AI getting their data
// (docs/plans/ongoing/public-release.md): it sends without opening the app.

const mockWrite = jest.fn();
jest.mock('@/lib/share/extensionDefaults', () => ({ writeShareDefaults: (...a: unknown[]) => mockWrite(...a) }));
jest.mock('@/lib/env', () => ({ shareGroup: 'group.test', supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon', engineUrl: 'https://engine' }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({ listShareTargets: async () => [{ orgId: 'o1' }] }));
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } } }) }));
const mockOrgs: object[] = [];
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ organizations: mockOrgs }) }));
let mockConsent: { agreed: boolean; known: boolean };
jest.mock('@/lib/aiConsent', () => ({ useAiConsent: () => mockConsent }));

beforeEach(() => mockWrite.mockClear());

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
