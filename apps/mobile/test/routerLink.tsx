import { cloneElement, type ReactElement } from 'react';

/**
 * expo-router's `Link asChild` for tests that mock the router: pressing its child goes where the link says, through
 * the mocked `router`, so a test asserts `router.push(href)` whether the row is a link or calls it.
 */
export function Link({ href, replace, children }: { href: unknown; replace?: boolean; children: ReactElement<{ onPress?: () => void }> }) {
  const go = () => {
    children.props.onPress?.();
    const { router } = jest.requireMock('expo-router') as { router: { push: (to: unknown) => void; replace: (to: unknown) => void } };
    if (replace) router.replace(href);
    else router.push(href);
  };
  return cloneElement(children, { onPress: go });
}
