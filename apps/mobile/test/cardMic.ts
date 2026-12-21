import { fireEvent } from '@testing-library/react-native';

/** A tap on a card's write button (components/card/WriteButton.tsx): opens its note box, where the mic is. */
export function tapCardWrite(button: Parameters<typeof fireEvent>[0]) {
  return fireEvent.press(button);
}
