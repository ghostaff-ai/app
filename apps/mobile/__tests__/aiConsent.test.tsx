import type { Connection } from '@ghostaff/shared';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import AiData from '@/app/(app)/datos-ia';
import { AppState } from 'react-native';
import { CONSENT_WAIT_MS, FIRST_RETRY_MS, useAiConsent, whoGetsIt } from '@/lib/aiConsent';
import { cacheWritten, clearCache, setCacheOwner } from '@/lib/cache';

// The permission before a person's data goes to an AI (docs/plans/ongoing/public-release.md, item 1).

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ghost/GhostViewer', () => ({ GhostViewer: () => null }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
const mockHas = jest.fn();
const mockAgree = jest.fn();
jest.mock('@ghostaff/shared/services', () => ({ hasAgreedToAi: (...a: unknown[]) => mockHas(...a), agreeToAi: (...a: unknown[]) => mockAgree(...a) }));
const mockSignOut = jest.fn();
jest.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'ana' } }, signOut: mockSignOut }) }));
jest.mock('@/lib/org/ActiveOrgContext', () => ({ useActiveOrg: () => ({ active: { id: 'org-1', name: 'Panadería' } }) }));
let mockConnections: { items: object[]; loaded: boolean };
jest.mock('@/lib/hooks/useConnections', () => ({ useConnections: () => mockConnections }));

const ai = (provider: string, forAgents = true) => ({ kind: 'ai', provider, forAgents }) as Connection;

beforeEach(async () => {
  await clearCache();
  setCacheOwner('ana');
  mockHas.mockReset().mockResolvedValue(false);
  mockAgree.mockReset().mockResolvedValue(undefined);
  mockConnections = { items: [ai('claude')], loaded: true };
});

describe('«Tus datos y la IA»', () => {
  it('names the AI the space uses, where it is, the others it could use and who writes down the voice notes', async () => {
    await render(<AiData />);
    expect(screen.getByText('Anthropic (Claude), en Estados Unidos')).toBeTruthy();
    expect(screen.getByText('Tu espacio, u otro en el que entres, puede usar también OpenAI o Google Cloud.')).toBeTruthy();
    expect(screen.getByText('Las pasa a texto Google, en la Unión Europea')).toBeTruthy();
  });

  it('names all of them when the space has none connected yet', async () => {
    mockConnections = { items: [], loaded: true };
    await render(<AiData />);
    expect(screen.getByText('A la IA que conecte tu espacio: Anthropic (Claude), OpenAI o Google Cloud')).toBeTruthy();
  });

  it('takes no yes before it can say to which AI', async () => {
    mockConnections = { items: [], loaded: false };
    await render(<AiData />);
    expect(screen.getByRole('button', { name: 'De acuerdo' })).toBeDisabled();
    expect(screen.queryByText(/A la IA que conecte/)).toBeNull();
  });

  it('keeps the yes and lets the person in', async () => {
    const { result } = await renderHook(() => useAiConsent('ana'));
    await waitFor(() => expect(result.current).toMatchObject({ agreed: false, known: true }));
    await render(<AiData />);
    await fireEvent.press(screen.getByTestId('ai-consent-agree'));
    expect(mockAgree).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.agreed).toBe(true));
  });

  it('says why when it couldn’t be kept, and lets nobody in', async () => {
    mockAgree.mockRejectedValue(new Error('Network request failed'));
    const { result } = await renderHook(() => useAiConsent('ana'));
    await render(<AiData />);
    await fireEvent.press(screen.getByTestId('ai-consent-agree'));
    expect(await screen.findByText('Sin conexión. Revisa tu red y vuelve a intentarlo.')).toBeTruthy();
    expect(result.current.agreed).toBe(false);
  });
});

describe('whether they agreed', () => {
  it('is known from the phone the next time, with no network', async () => {
    mockHas.mockResolvedValue(true);
    const first = await renderHook(() => useAiConsent('ana'));
    await waitFor(() => expect(first.result.current.agreed).toBe(true));
    await act(async () => cacheWritten());
    await first.unmount();
    setCacheOwner(null);
    setCacheOwner('ana');
    mockHas.mockRejectedValue(new Error('Network request failed'));
    const { result } = await renderHook(() => useAiConsent('ana'));
    await waitFor(() => expect(result.current).toMatchObject({ agreed: true, known: true, error: null }));
  });

  it('is not guessed when it can’t be read and nothing was kept', async () => {
    mockHas.mockRejectedValue(new Error('Network request failed'));
    const { result } = await renderHook(() => useAiConsent('ana'));
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current).toMatchObject({ agreed: false, known: false });
  });

  describe('goes on being asked after a read that failed', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });
    const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

    it('by itself, less often each time, until it is known', async () => {
      mockHas.mockRejectedValue(new Error('Network request failed'));
      const { result } = await renderHook(() => useAiConsent('ana'));
      await pass(0);
      expect(mockHas).toHaveBeenCalledTimes(1);
      await pass(FIRST_RETRY_MS);
      expect(mockHas).toHaveBeenCalledTimes(2);
      await pass(FIRST_RETRY_MS);
      expect(mockHas).toHaveBeenCalledTimes(2);
      mockHas.mockResolvedValue(true);
      await pass(FIRST_RETRY_MS);
      await pass(0);
      expect(result.current).toMatchObject({ agreed: true, known: true, error: null });
      await pass(600_000);
      expect(mockHas).toHaveBeenCalledTimes(3);
    });

    it('at once on coming back to the app', async () => {
      const listen = jest.spyOn(AppState, 'addEventListener');
      mockHas.mockRejectedValueOnce(new Error('Network request failed'));
      const { result } = await renderHook(() => useAiConsent('ana'));
      await pass(0);
      expect(result.current.known).toBe(false);
      await act(async () => listen.mock.calls.at(-1)![1]('active'));
      expect(result.current).toMatchObject({ agreed: false, known: true });
    });

    it('and one that never answers counts as failed, so nobody is kept at the door', async () => {
      mockHas.mockReturnValue(new Promise(() => {}));
      const { result } = await renderHook(() => useAiConsent('ana'));
      await pass(CONSENT_WAIT_MS - 1);
      expect(result.current.error).toBeNull();
      await pass(1);
      expect(result.current.error).toBeTruthy();
    });
  });
});

it('counts each AI once, and only what the agents use', () => {
  expect(whoGetsIt([ai('claude'), ai('anthropic'), ai('openai', false)])).toEqual({ now: [{ name: 'Anthropic (Claude)', where: 'en Estados Unidos' }], others: 'OpenAI o Google Cloud' });
  expect(whoGetsIt([ai('vertex')]).now).toEqual([{ name: 'Google Cloud', where: 'en la Unión Europea' }]);
  expect(whoGetsIt([ai('claude'), ai('openai'), ai('vertex')]).others).toBe('');
});
