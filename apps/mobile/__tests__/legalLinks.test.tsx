import { fireEvent, render, screen } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';

// The privacy policy and the terms (docs/plans/ongoing/public-release.md, item 3): only where a site serves them.

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })) }));
let mockSite: string | undefined;
jest.mock('expo-constants', () => ({ __esModule: true, default: { get expoConfig() { return { extra: { legalSite: mockSite } }; } } }));

const load = (site: string | undefined) => {
  mockSite = site;
  let links!: typeof import('@/components/LegalLinks');
  jest.isolateModules(() => {
    links = require('@/components/LegalLinks');
  });
  return links;
};

it('shows nothing while the environment has no site for them', async () => {
  const { LegalLinks } = load('');
  await render(<LegalLinks />);
  expect(screen.queryByTestId('legal-links')).toBeNull();
});

it('opens each page of the site the environment names', async () => {
  const { LegalLinks } = load('https://example.test');
  await render(<LegalLinks />);
  await fireEvent.press(screen.getByText('Privacidad'));
  expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://example.test/privacidad');
  await fireEvent.press(screen.getByText('Términos'));
  expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://example.test/terminos');
});
