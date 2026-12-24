import { render, screen } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { ListRow, PressableLink } from '@/components/ui';

// A row that opens a screen is a link: on the web it opens in a new tab and is read as one.

const mockLink = jest.fn();
jest.mock('expo-router', () => ({
  Link: ({ children, ...props }: { children: unknown }) => {
    mockLink(props);
    return children;
  },
}));

it('is read as a link, and goes on top of the screen as router.push does, unless it takes its place', async () => {
  const { rerender } = await render(<ListRow title="Archivos" href="/archivos" />);
  expect(screen.getByRole('link', { name: 'Archivos' })).toBeTruthy();
  expect(mockLink).toHaveBeenLastCalledWith(expect.objectContaining({ href: '/archivos', push: true }));
  await rerender(<ListRow title="Archivos" href="/archivos" replace />);
  expect(mockLink).toHaveBeenLastCalledWith(expect.objectContaining({ push: false, replace: true }));
});

it('lets a card be a link the same way, keeping its long press', async () => {
  await render(<PressableLink href="/general" accessibilityLabel="General" onLongPress={() => {}} />);
  expect(screen.getByRole('link', { name: 'General' })).toBeTruthy();
  expect(mockLink).toHaveBeenLastCalledWith(expect.objectContaining({ href: '/general', push: true }));
});

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const path = join(dir, f);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : [];
  });

it('takes `href`, never a press that only pushes a screen', () => {
  const root = join(__dirname, '..');
  const pushing = ['app', 'components']
    .flatMap((d) => files(join(root, d)))
    .filter((f) =>
      readFileSync(f, 'utf8')
        .split('<ListRow')
        .slice(1)
        .some((rest) => /^(?:(?!\/>|<Button|<Pressable)[\s\S])*?\sonPress=\{(?:[^{}\n]*\? )?\(\) => router\.push\(/.test(rest)),
    )
    .map((f) => f.slice(root.length + 1));
  expect(pushing).toEqual([]);
});
