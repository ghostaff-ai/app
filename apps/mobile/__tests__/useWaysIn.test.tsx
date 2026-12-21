import { act, renderHook } from '@testing-library/react-native';
import { useWaysIn } from '@/lib/hooks/useWaysIn';

// A way-in card answers the moment it is tapped (AGENTS.md, «It feels instant»), and what is stored wins after.

const mockList = jest.fn();
const mockAnswer = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@ghostaff/shared/services', () => ({
  listWaysIn: (...a: unknown[]) => mockList(...a),
  answerWayIn: (...a: unknown[]) => mockAnswer(...a),
}));

const offered = { way: 'correo', offeredAt: '2026-12-20T10:00:00Z', answer: null };

beforeEach(() => {
  mockList.mockReset().mockResolvedValue([offered]);
  mockAnswer.mockReset();
});

it('shows the answer before the database has it', async () => {
  mockAnswer.mockReturnValue(new Promise(() => {}));
  const { result } = await renderHook(() => useWaysIn('o1'));
  await act(async () => {});
  await act(async () => {
    void result.current.answer('correo', 'no');
  });
  expect(result.current.rows.correo).toEqual({ ...offered, answer: 'no' });
  expect(mockAnswer).toHaveBeenCalledWith({}, 'o1', 'correo', 'no');
});

it('refused, shows what is stored again and says so', async () => {
  let refuse: (e: Error) => void = () => {};
  mockAnswer.mockReturnValue(new Promise((_, rej) => (refuse = rej)));
  const { result } = await renderHook(() => useWaysIn('o1'));
  await act(async () => {});
  let answered!: Promise<void>;
  await act(async () => {
    answered = result.current.answer('correo', 'no');
  });
  await act(async () => {
    refuse(new Error('sin red'));
    await expect(answered).rejects.toThrow('sin red');
  });
  expect(result.current.rows.correo).toEqual(offered);
});
