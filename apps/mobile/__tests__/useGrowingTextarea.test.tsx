import { Platform } from 'react-native';
import { render } from '@testing-library/react-native';
import { useRef } from 'react';
import { fitTextarea, type Textarea, useGrowingTextarea } from '@/lib/hooks/useGrowingTextarea';

/** A textarea whose content is `lines` lines of 22 px, and which records every height it is given. */
function fakeTextarea(lines: number): Textarea & { heights: string[]; lines: number } {
  const node = {
    heights: [] as string[],
    lines,
    scrollTop: 0,
    clientWidth: 300,
    style: {} as { height: string },
    get scrollHeight() {
      // A textarea never reports less than its set height: only `auto` lets it shrink to its content.
      const content = node.lines * 22;
      const set = parseFloat(node.style.height);
      return Number.isNaN(set) ? content : Math.max(set, content);
    },
  };
  Object.defineProperty(node.style, 'height', {
    get: () => node.heights[node.heights.length - 1] ?? '',
    set: (v: string) => node.heights.push(v),
  });
  return node;
}

describe('fitTextarea', () => {
  it('grows the box to its text', () => {
    const node = fakeTextarea(3);
    fitTextarea(node);
    expect(node.style.height).toBe('66px');
  });

  it('shrinks it when lines go, through auto', () => {
    const node = fakeTextarea(5);
    fitTextarea(node);
    node.lines = 1;
    fitTextarea(node);
    expect(node.heights).toEqual(['auto', '110px', 'auto', '22px']);
  });

  it('keeps where the text was scrolled to', () => {
    const node = fakeTextarea(12);
    node.scrollTop = 80;
    fitTextarea(node);
    expect(node.scrollTop).toBe(80);
  });
});

describe('useGrowingTextarea', () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });

  function Box({ node, text }: { node: Textarea; text: string }) {
    const ref = useRef<unknown>(node);
    useGrowingTextarea(ref, text);
    return null;
  }

  it('on the web, fits the box on mount and whenever the text changes, also when code sets it', async () => {
    Platform.OS = 'web';
    const node = fakeTextarea(1);
    const { rerender } = await render(<Box node={node} text="" />);
    expect(node.style.height).toBe('22px');
    node.lines = 4;
    await rerender(<Box node={node} text={'a\nb\nc\nd'} />);
    expect(node.style.height).toBe('88px');
    // Sent: the text is cleared by code, and the box goes back to one line.
    node.lines = 1;
    await rerender(<Box node={node} text="" />);
    expect(node.style.height).toBe('22px');
  });

  it('does not measure again when nothing changed', async () => {
    Platform.OS = 'web';
    const node = fakeTextarea(2);
    const { rerender } = await render(<Box node={node} text="hola" />);
    const count = node.heights.length;
    await rerender(<Box node={node} text="hola" />);
    expect(node.heights.length).toBe(count);
  });

  it('leaves native alone', async () => {
    Platform.OS = 'ios';
    const node = fakeTextarea(3);
    await render(<Box node={node} text="hola" />);
    expect(node.heights).toEqual([]);
  });
});
