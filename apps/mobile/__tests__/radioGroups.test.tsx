import { render, screen, within } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { ListRow, ListSection } from '@/components/ui';

// A screen reader says «1 de 3» and what is being chosen only when the options sit in a radio group with a name.

jest.mock('expo-router', () => ({ Link: ({ children }: { children: unknown }) => children }));

it('groups a list of choices under what is chosen, and leaves any other list alone', async () => {
  const { rerender } = await render(
    <ListSection choice="Hora del resumen">
      <ListRow title="8:00" checked onPress={() => {}} />
      <ListRow title="9:00" checked={false} onPress={() => {}} />
    </ListSection>,
  );
  const group = screen.getByLabelText('Hora del resumen');
  expect(group.props.accessibilityRole).toBe('radiogroup');
  expect(within(group).getAllByRole('radio')).toHaveLength(2);
  await rerender(
    <ListSection>
      <ListRow testID="row" title="Ana" checked multiple onPress={() => {}} />
    </ListSection>,
  );
  expect(screen.queryByLabelText('Hora del resumen')).toBeNull();
  expect(screen.getByTestId('row').props.accessibilityRole).toBe('checkbox');
});

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const path = join(dir, f);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : [];
  });

it('has a named group in every file with choices of one', () => {
  const root = join(__dirname, '..');
  // They draw a single option: whoever draws the set gives it its group.
  const single = ['components/onboarding/OptionCard.tsx'];
  const bare = ['app', 'components']
    .flatMap((d) => files(join(root, d)))
    .map((f) => ({ name: f.slice(root.length + 1), src: readFileSync(f, 'utf8') }))
    .filter(({ src }) => {
      const oneOf = /accessibilityRole="radio"/.test(src) || /<OptionCard\b/.test(src) || (/<ListRow\b(?:(?!\/>)[\s\S])*?\schecked=/.test(src) && !/\smultiple\n/.test(src)) || /<Chip\b(?:(?!\bmultiple\b)(?!\/>)[\s\S])*\/>/.test(src);
      const groups = src.match(/accessibilityRole="radiogroup"/g)?.length ?? 0;
      const named = src.match(/accessibilityRole="radiogroup"[^>]*?accessibilityLabel=/g)?.length ?? 0;
      return (oneOf && !groups && !/<ListSection\b[^>]*\schoice=/.test(src)) || groups !== named;
    })
    .map(({ name }) => name)
    .filter((f) => !single.includes(f));
  expect(bare).toEqual([]);
});
