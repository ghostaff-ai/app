import { act, render, screen } from '@testing-library/react-native';
import { SMILE_MS, WorkingFace } from '@/components/chat/working/WorkingFace';

// The agent's ghost beside its reply (agent-working-look.md, decision 1):
// glowing while it works, smiling for a moment once it finishes.

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('WorkingFace', () => {
  it('glows while the agent works', async () => {
    await render(<WorkingFace ghost="base" state="working" writing={false} still={false} />);
    expect(screen.getByTestId('working-glow', { includeHiddenElements: true })).toBeTruthy();
  });

  it('stays still when the phone asks for less motion', async () => {
    await render(<WorkingFace ghost="base" state="working" writing={false} still />);
    expect(screen.queryByTestId('working-glow', { includeHiddenElements: true })).toBeNull();
  });

  it('smiles for a moment when it finishes, then looks as always', async () => {
    const { rerender } = await render(<WorkingFace ghost="base" state="working" writing still={false} />);
    expect(screen.queryByTestId('working-smile')).toBeNull();
    await rerender(<WorkingFace ghost="base" state="done" writing={false} still={false} />);
    expect(screen.getByTestId('working-smile')).toBeTruthy();
    expect(screen.queryByTestId('working-glow', { includeHiddenElements: true })).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(SMILE_MS);
    });
    expect(screen.queryByTestId('working-smile')).toBeNull();
  });

  it('does not smile at a reply that was already finished', async () => {
    await render(<WorkingFace ghost="base" state="done" writing={false} still={false} />);
    expect(screen.queryByTestId('working-smile')).toBeNull();
  });

  it('does not smile when the reply could not finish', async () => {
    const { rerender } = await render(<WorkingFace ghost="base" state="working" writing still={false} />);
    await rerender(<WorkingFace ghost="base" state="failed" writing={false} still={false} />);
    expect(screen.queryByTestId('working-smile')).toBeNull();
  });

  it('rests while the reply waits for an AI account to come back', async () => {
    await render(<WorkingFace ghost="base" state="working" paused writing={false} still={false} />);
    expect(screen.queryByTestId('working-glow', { includeHiddenElements: true })).toBeNull();
  });

  it('gives each glow its own gradient, as the web shares one page', async () => {
    await render(
      <>
        <WorkingFace ghost="base" state="working" writing={false} still={false} />
        <WorkingFace ghost="base" state="working" writing={false} still={false} />
      </>,
    );
    const gradients = JSON.stringify(screen.toJSON()).match(/"name":"working-glow[^"]*"/g) ?? [];
    expect(gradients).toHaveLength(2);
    expect(new Set(gradients).size).toBe(2);
  });
});
