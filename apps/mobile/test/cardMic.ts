import { fireEvent } from '@testing-library/react-native';

/** A tap on a card's mic (components/card/CardMic.tsx): opens its note box to type. Its hold is a gesture, so a test taps it the way a screen reader does. */
export function tapCardMic(mic: Parameters<typeof fireEvent>[0]) {
  return fireEvent(mic, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
}
