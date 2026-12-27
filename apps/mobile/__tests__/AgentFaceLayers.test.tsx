import type { Decision, GhostPart } from '@ghostaff/shared';
import { render, screen } from '@testing-library/react-native';
import { Animated } from 'react-native';
import { DecisionCard } from '@/components/DecisionCard';
import { AgentFace, dressedLayers, placeLayers } from '@/components/ghost/AgentFace';
import { OwnerFace } from '@/components/plan/OwnerFace';
import { GHOSTS } from '@/lib/team';
import { DRESSED_BASE_BOX, DRESSED_BASE_HAPPY, DRESSED_BASE_PICTURE } from '@/lib/team/parts';

// An agent's ghost wherever it is small (components/ghost/AgentFace.tsx, ghost-creator.md): its own ghost's picture,
// or, dressed, the bare base's picture with each part's layer on it, the whole outfit fit in the box.

let mockParts: GhostPart[] = [];
jest.mock('@/lib/hooks/useGhostParts', () => ({ useGhostPartsKnown: () => mockParts }));

const part = (id: string, slot: 'head' | 'body', box: [number, number, number, number] | null): GhostPart => ({
  part: id,
  slot,
  name: id,
  model: `${id}-0123456789ab.glb`,
  bytes: 1,
  picture: box ? { file: `${id}-0123456789ab.png`, box } : null,
});
const HAT = part('top-hat', 'head', [55, -63, 130, 93]);
const CAPE = part('cape', 'body', [4, 92, 220, 149]);
const BACKPACK = part('backpack', 'body', null);

beforeEach(() => {
  mockParts = [HAT, CAPE, BACKPACK];
});

describe('AgentFace', () => {
  it('draws an undressed agent as its own ghost, as before', async () => {
    await render(<AgentFace ghost="finanzas" size={36} />);
    const face = screen.getByTestId('agent-ghost');
    expect(face.props.source).toEqual(GHOSTS.finanzas.picture);
    expect(face.props.style).toEqual(expect.arrayContaining([{ width: 36, height: 36 }]));
  });

  it('draws a dressed agent as the bare base with the body\'s part, then the head\'s, on it', async () => {
    await render(<AgentFace ghost="finanzas" appearance={{ parts: { head: 'top-hat', body: 'cape' } }} size={64} />);
    const layers = screen.getByTestId('agent-ghost').props.children.flat().filter(Boolean);
    expect(layers.map((l: { props: { source: unknown } }) => l.props.source)).toEqual([
      DRESSED_BASE_PICTURE,
      { uri: expect.stringMatching(/\/ghost-parts\/cape-0123456789ab\.png$/) },
      { uri: expect.stringMatching(/\/ghost-parts\/top-hat-0123456789ab\.png$/) },
    ]);
    expect(screen.queryByText('finanzas')).toBeNull();
  });

  it('leaves off a part with no picture, and shows the bare base while the parts are unknown', async () => {
    const { rerender } = await render(<AgentFace ghost="base" appearance={{ parts: { body: 'backpack' } }} size={40} />);
    expect(screen.queryByTestId(/^face-part-/)).toBeNull();
    mockParts = [];
    await rerender(<AgentFace ghost="base" appearance={{ parts: { head: 'top-hat' } }} size={40} />);
    expect(screen.queryByTestId(/^face-part-/)).toBeNull();
    expect(screen.getByTestId('agent-ghost')).toBeTruthy();
  });

  it('fades in the smiling eyes over the base, under what it wears', async () => {
    const happy = new Animated.Value(0.5);
    await render(<AgentFace ghost="base" appearance={{ parts: { head: 'top-hat' } }} size={40} happy={happy} />);
    const smile = screen.getByTestId('happy-ghost');
    expect(smile.props.source).toEqual(DRESSED_BASE_HAPPY);
    const layers = screen.getByTestId('agent-ghost').props.children.flat().filter(Boolean);
    expect(layers.map((l: { props: { testID?: string } }) => l.props.testID)).toEqual([undefined, 'happy-ghost', 'face-part-top-hat-0123456789ab.png']);
  });
});

describe('placing the layers', () => {
  it('fits the whole outfit in the box, so a tall hat makes the ghost smaller and keeps it centred', () => {
    const placed = placeLayers(dressedLayers({ parts: { head: 'top-hat' } }, [HAT]), 100, 'outfit');
    const scale = 100 / (256 + 63);
    expect(placed[0]!.style.top).toBeCloseTo(63 * scale);
    expect(placed[0]!.style.height).toBeCloseTo(256 * scale);
    expect(placed[1]!.style.top).toBeCloseTo(0);
    // Centred across: the base is 221 wide.
    expect(placed[0]!.style.left).toBeCloseTo((100 - 221 * scale) / 2);
  });

  it('fits only the bare base with `base`, what it wears reaching outside the box', () => {
    const placed = placeLayers(dressedLayers({ parts: { head: 'top-hat' } }, [HAT]), 256, 'base');
    expect(placed[0]!.style).toMatchObject({ top: 0, height: 256, width: DRESSED_BASE_BOX[2] });
    expect(placed[1]!.style.top).toBe(-63);
  });

  it('draws the bare base alone, as its own picture fills it', () => {
    const placed = placeLayers(dressedLayers({ parts: {} }, mockParts), 256, 'outfit');
    expect(placed).toHaveLength(1);
    expect(placed[0]!.style).toMatchObject({ top: 0, height: 256 });
  });
});

describe('a dressed agent where it is small', () => {
  const decision = {
    id: 'd1',
    question: '¿Pagamos la factura?',
    proposedBy: 'finanzas',
    createdOn: '2026-12-20',
    agent: { id: 'a1', name: 'Finanzas', ghost: 'finanzas', appearance: { parts: { head: 'top-hat' } } },
    answer: null,
    dueOn: null,
  } as unknown as Decision;

  it('asks a decision dressed', async () => {
    await render(<DecisionCard decision={decision} onPress={() => {}} />);
    expect(screen.getByTestId('face-part-top-hat-0123456789ab.png')).toBeTruthy();
  });

  it('asks it as its own ghost when undressed', async () => {
    await render(<DecisionCard decision={{ ...decision, agent: { ...decision.agent!, appearance: null } }} onPress={() => {}} />);
    expect(screen.getByTestId('agent-ghost').props.source).toEqual(GHOSTS.finanzas.picture);
  });

  it('does a task dressed', async () => {
    await render(<OwnerFace look={{ kind: 'agent', name: 'Finanzas', ghost: 'finanzas', appearance: { parts: { body: 'cape' } }, agentId: 'a1' }} size={20} />);
    expect(screen.getByTestId('face-part-cape-0123456789ab.png', { includeHiddenElements: true })).toBeTruthy();
  });
});
