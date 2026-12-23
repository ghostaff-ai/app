import type { PlanTask } from '@ghostaff/shared';
import { act, render } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { BoardDrag, useDraggableCard, useDropZone } from '@/components/plan/BoardDrag';
import type { MoveTarget } from '@/lib/planBoard';
import { task } from '@/test/planFixtures';

// The drag itself (web only), with the window and the measured boxes stood in: what the card under the pointer
// is dropped on. Where it may land is planBoard's (`landingZone`); this pins that the drag asks it.

const box = (left: number) => ({ getBoundingClientRect: () => ({ left, top: 0, width: 100, height: 100 }) });
const listeners = new Map<string, (e: unknown) => void>();
let press: (at: { x: number; y: number }) => void = () => {};

function Zone({ id, target, left }: { id: string; target: MoveTarget; left: number }) {
  const { ref } = useDropZone(id, target);
  useEffect(() => {
    ref.current = box(left) as never;
  }, [ref, left]);
  return null;
}

function Card({ of }: { of: PlanTask }) {
  const drag = useDraggableCard(of, false);
  useEffect(() => {
    drag.ref.current = box(0) as never;
    press = ({ x, y }) => drag.onPointerDown?.({ nativeEvent: { button: 0, clientX: x, clientY: y } });
  });
  return null;
}

// The board measures its own view to place the copy under the pointer: under test a view has no box, and the
// copy no style, so both are given to the class every view's ref is.
function Measurable() {
  return (
    <View
      ref={(node) => {
        if (node) Object.assign(Object.getPrototypeOf(node) as object, { ...box(0), style: {} });
      }}
    />
  );
}

const win = globalThis as unknown as Record<string, unknown>;
const saved = { add: win.addEventListener, remove: win.removeEventListener, document: win.document };

beforeEach(() => {
  listeners.clear();
  jest.replaceProperty(Platform, 'OS', 'web');
  win.addEventListener = (type: string, f: (e: unknown) => void) => listeners.set(type, f);
  win.removeEventListener = (type: string) => listeners.delete(type);
  win.document = { body: { style: { cursor: '', userSelect: '' } } };
});
afterEach(() => {
  jest.restoreAllMocks();
  win.addEventListener = saved.add;
  win.removeEventListener = saved.remove;
  win.document = saved.document;
});

async function dropOn(of: PlanTask, x: number) {
  const onDrop = jest.fn();
  await render(
    <BoardDrag enabled onDrop={onDrop} ghost={() => null}>
      <Zone id="col:done" target={{ state: 'done' }} left={200} />
      <Zone id="chip:android" target={{ milestone: 'android' }} left={400} />
      <Card of={of} />
      <Measurable />
    </BoardDrag>,
  );
  await act(async () => press({ x: 10, y: 10 }));
  await act(async () => {
    listeners.get('pointermove')!({ clientX: x, clientY: 50, preventDefault: () => {} });
  });
  await act(async () => {
    listeners.get('pointerup')!({ clientX: x, clientY: 50 });
  });
  return onDrop;
}

const mirrored = task('plan', { source: { repo: 'ghostaff-ai/app', plan: 'plan', stage: 'ongoing' } });

describe('a dragged card', () => {
  it('lands on a column, unless it mirrors a plan of the code', async () => {
    expect(await dropOn(task('own'), 250)).toHaveBeenCalledWith(expect.objectContaining({ id: 'own' }), { state: 'done' });
    expect(await dropOn(mirrored, 250)).not.toHaveBeenCalled();
  });

  it('that mirrors a plan still lands on a milestone', async () => {
    expect(await dropOn(mirrored, 450)).toHaveBeenCalledWith(mirrored, { milestone: 'android' });
  });
});
