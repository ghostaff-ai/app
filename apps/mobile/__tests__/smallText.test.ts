import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// The type scale's smallest is `text-caption`, 12. What is smaller is here, with why it may be.
const SMALLER: Record<string, string> = {
  'components/chat/Bubble.tsx': 'the time in a bubble, 11 as in WhatsApp; its label says it too',
  'components/chat/FileBubble.tsx': 'a file’s kind on its colour, said again beside it',
};

const root = join(__dirname, '..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const path = join(dir, f);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : [];
  });

it('writes nothing below 12, but for the exceptions', () => {
  const small = ['app', 'components']
    .flatMap((d) => files(join(root, d)))
    .filter((f) => /text-\[(?:[1-9]|1[01])(?:\.\d+)?px\]|fontSize(?:: |=\{)(?:[1-9]|1[01])(?:\.\d+)?\b(?!\s*\*)/.test(readFileSync(f, 'utf8')))
    .map((f) => f.slice(root.length + 1));
  expect(small.sort()).toEqual(Object.keys(SMALLER).sort());
});
