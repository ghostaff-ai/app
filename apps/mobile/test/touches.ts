import { act } from '@testing-library/react-native';

type Element = { props: Record<string, any> };

// A finger on a PanResponder (the swipe to reply, the mic's hold and slide), driven
// through the responder events React Native sends, with the touch history its
// gesture state is computed from. Coordinates are relative to where it went down;
// `locationX`/`locationY` (where in the view) add the point it went down at.
// The handlers are called as the responder system calls them, once the view holds
// the touch: Testing Library's fireEvent asks a PanResponder whether it wants a
// touch with no event, and takes its «no» for a disabled view.

let clock = 1;

function event(x: number, y: number, from: { x: number; y: number }, start = { x: 0, y: 0 }) {
  clock += 16;
  const touch = {
    touchActive: true,
    startPageX: 0,
    startPageY: 0,
    startTimeStamp: 0,
    currentPageX: x,
    currentPageY: y,
    currentTimeStamp: clock,
    previousPageX: from.x,
    previousPageY: from.y,
    previousTimeStamp: clock - 16,
  };
  return {
    nativeEvent: { touches: [{ pageX: x, pageY: y }], changedTouches: [{ pageX: x, pageY: y }], pageX: x, pageY: y, locationX: start.x + x, locationY: start.y + y, timestamp: clock },
    touchHistory: { numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: clock, touchBank: [touch] },
  };
}

/** Puts a finger down on `view` (at `start` in it); each `to` moves it there; `up` lets go. */
export async function finger(view: Element, start = { x: 0, y: 0 }) {
  let at = { x: 0, y: 0 };
  await act(async () => view.props.onResponderGrant(event(0, 0, at, start)));
  return {
    to: async (x: number, y = 0) => {
      const e = event(x, y, at, start);
      at = { x, y };
      await act(async () => view.props.onResponderMove(e));
    },
    up: async () => act(async () => view.props.onResponderRelease(event(at.x, at.y, at, start))),
  };
}
