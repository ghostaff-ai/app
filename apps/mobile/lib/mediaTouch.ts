// A finger on a video, a picture or the mic belongs to it: dragging a timeline sideways, or sliding the mic to
// cancel, must never answer the card it is on. The deck (the ancestor, asked first) starts each touch with `newTouch`; the media under the finger,
// asked after it, claims it; the deck then takes no swipe from it. One finger at a time, so one flag.

let claimed = false;

/** For the deck's onStartShouldSetPanResponderCapture: a new touch, nobody's yet. Never takes it. */
export function newTouch(): boolean {
  claimed = false;
  return false;
}

/** For the media's onStartShouldSetResponderCapture: this touch is on it. Never takes it. */
export function claimTouch(): boolean {
  claimed = true;
  return false;
}

/** Whether the touch going on started on a video or a picture. */
export const onMedia = (): boolean => claimed;
