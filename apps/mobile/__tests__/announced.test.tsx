import { render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { ErrorText } from '@/components/ui';

// An error is heard, not only seen: on the phones by telling the screen reader what to say (iOS has no live
// regions), on the web by the `alert` role, which browsers say when it arrives.

const os = Platform.OS;
let say: jest.SpyInstance;
beforeEach(() => {
  say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
});
afterEach(() => {
  say.mockRestore();
  Platform.OS = os;
});

describe.each(['ios', 'android'] as const)('an error on %s', (platform) => {
  beforeEach(() => {
    Platform.OS = platform;
  });

  it('is said when it appears, once, and again when it comes back', async () => {
    const { rerender } = await render(<ErrorText>{null}</ErrorText>);
    expect(say).not.toHaveBeenCalled();
    await rerender(<ErrorText>Sin conexión</ErrorText>);
    await rerender(<ErrorText>Sin conexión</ErrorText>);
    expect(say.mock.calls.map((c) => c[0])).toEqual(['Sin conexión']);
    await rerender(<ErrorText>{null}</ErrorText>);
    await rerender(<ErrorText>Sin conexión</ErrorText>);
    expect(say).toHaveBeenCalledTimes(2);
  });

  it('is said when it is mounted with its text, whole, though written in pieces', async () => {
    await render(
      <ErrorText>
        No se ha enviado. {'Sin conexión'}
      </ErrorText>,
    );
    expect(say).toHaveBeenCalledWith('No se ha enviado. Sin conexión', { queue: true });
  });
});

it('is an alert on the web, and nothing at all without an error', async () => {
  Platform.OS = 'web';
  const { rerender } = await render(<ErrorText>Sin conexión</ErrorText>);
  expect(screen.getByText('Sin conexión').props.role).toBe('alert');
  expect(say).not.toHaveBeenCalled();
  await rerender(<ErrorText>{null}</ErrorText>);
  expect(screen.toJSON()).toBeNull();
});
