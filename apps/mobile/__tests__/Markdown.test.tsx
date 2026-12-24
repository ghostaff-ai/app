import { render, screen, fireEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { hasTable, Markdown } from '@/components/chat/Markdown';

jest.mock('expo-router', () => ({ Link: jest.requireActual('../test/routerLink').Link, router: { push: jest.fn() } }));
const mockOpenFile = jest.fn(async () => {});
jest.mock('@/lib/openFile', () => ({ openFile: (...a: unknown[]) => mockOpenFile(...(a as [])) }));
// Each run of text drawn goes through it once: what a render draws again.
const mockSplit = jest.fn();
jest.mock('@ghostaff/shared', () => {
  const real = jest.requireActual('@ghostaff/shared');
  return { ...real, splitMentions: (text: string, names: string[]) => (mockSplit(text), real.splitMentions(text, names)) };
});

/** Every string rendered, joined, to assert on what a person would read. */
function allText(): string {
  return JSON.stringify(screen.toJSON());
}

describe('Markdown', () => {
  it('renders bold text without its asterisks', async () => {
    await render(<Markdown text="**Vuelve** ahora" names={[]} />);
    expect(screen.getByText('Vuelve')).toBeTruthy();
    expect(allText()).not.toContain('**');
  });

  it('renders list items without the dash marker', async () => {
    await render(<Markdown text={'- uno\n- dos'} names={[]} />);
    expect(screen.getByText('uno')).toBeTruthy();
    expect(screen.getByText('dos')).toBeTruthy();
    expect(screen.getAllByText('•')).toHaveLength(2);
    expect(allText()).not.toContain('- ');
  });

  it('sizes a list item by its text, not from a zero basis that collapses it in a bubble', async () => {
    // flex-1 measured as nothing inside a bubble sized to its content: on iOS an
    // agent's numbered reply came out a few letters wide, one word per line.
    await render(<Markdown text={'1. Quedan 38.170 de crédito en ElevenLabs.'} names={[]} />);
    const marker = screen.getByText('1.');
    const item = marker.parent!.children.find((ch) => typeof ch !== 'string' && ch !== marker) as { props: { className?: string } };
    expect(item.props.className).not.toMatch(/\bflex-1\b/);
    expect(item.props.className).toMatch(/\bshrink\b/);
  });

  it('keeps the numbers of an ordered list', async () => {
    await render(<Markdown text={'1. a\n2. b'} names={[]} />);
    expect(screen.getByText('1.')).toBeTruthy();
    expect(screen.getByText('2.')).toBeTruthy();
  });

  it('honours the start of an ordered list', async () => {
    await render(<Markdown text={'3. a\n4. b'} names={[]} />);
    expect(screen.getByText('3.')).toBeTruthy();
    expect(screen.getByText('4.')).toBeTruthy();
  });

  it('renders a nested list one level down', async () => {
    await render(<Markdown text={'- a\n  - b\n- c'} names={[]} />);
    expect(screen.getAllByText('•')).toHaveLength(3);
    expect(screen.getByText('b')).toBeTruthy();
  });

  it('draws task list items with a box marker and no bracket text', async () => {
    await render(<Markdown text={'- [ ] uno\n- [x] dos'} names={[]} />);
    expect(screen.getByText('uno')).toBeTruthy();
    expect(screen.getByText('dos')).toBeTruthy();
    expect(screen.getByText('☐')).toBeTruthy();
    expect(screen.getByText('☑')).toBeTruthy();
    expect(allText()).not.toMatch(/\[ \]|\[x\]/);
  });

  it('draws loose task list items (blank line between) the same way', async () => {
    await render(<Markdown text={'- [ ] uno\n\n- [x] dos'} names={[]} />);
    expect(screen.getByText('uno')).toBeTruthy();
    expect(screen.getByText('dos')).toBeTruthy();
    expect(screen.getByText('☐')).toBeTruthy();
    expect(screen.getByText('☑')).toBeTruthy();
    expect(allText()).not.toMatch(/\[ \]|\[x\]/);
  });

  it('shows wide list numbers', async () => {
    await render(<Markdown text={'100. a\n101. b'} names={[]} />);
    expect(screen.getByText('100.')).toBeTruthy();
    expect(screen.getByText('101.')).toBeTruthy();
  });

  it('hides reference definitions', async () => {
    await render(<Markdown text={'hola [r]\n\n[r]: https://x.y'} names={[]} />);
    expect(allText()).toContain('hola');
    expect(allText()).not.toContain('https://x.y');
  });

  it('opens a link with Linking', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await render(<Markdown text="[web](https://ghostaff.ai)" names={[]} />);
    await fireEvent.press(screen.getByText('web'));
    expect(open).toHaveBeenCalledWith('https://ghostaff.ai');
    open.mockRestore();
  });

  it('opens a file of the memory inside the app, and nothing else under that path', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await render(<Markdown text="[la gestoría](/memoria/proveedores/gestoria.md) y [esto](/memoria/../ajustes.md)" names={[]} />);
    await fireEvent.press(screen.getByText('la gestoría'));
    expect(router.push).toHaveBeenCalledWith('/memoria/proveedores/gestoria.md');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("opens a file of an agent's own memory inside the app", async () => {
    const id = '30000000-0000-0000-0000-000000000001';
    await render(<Markdown text={`[cómo trabajo](/agente/${id}/memoria/como-trabajo.md) y [esto](/agente/${id}/memoria/../x.md)`} names={[]} />);
    await fireEvent.press(screen.getByText('cómo trabajo'));
    expect(router.push).toHaveBeenCalledWith(`/agente/${id}/memoria/como-trabajo.md`);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('renders a link with a blocked scheme as plain text', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await render(<Markdown text="[x](javascript:alert(1))" names={[]} />);
    const node = screen.getByText('x');
    expect(node.props.accessibilityRole).toBeUndefined();
    expect(node.props.onPress).toBeUndefined();
    expect(screen.queryByRole('link')).toBeNull();
    await fireEvent.press(node);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('opens mailto links', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await render(<Markdown text="[mail](mailto:a@b.co)" names={[]} />);
    await fireEvent.press(screen.getByText('mail'));
    expect(open).toHaveBeenCalledWith('mailto:a@b.co');
    open.mockRestore();
  });

  it('swallows a failed open instead of leaving an unhandled rejection', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const open = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'));
    await render(<Markdown text="[web](https://ghostaff.ai)" names={[]} />);
    await fireEvent.press(screen.getByText('web'));
    await new Promise((r) => setTimeout(r, 0));
    expect(open).toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
    process.off('unhandledRejection', unhandled);
    open.mockRestore();
  });

  it('opens a file sent in the chat that a reply or a note links, and leaves a malformed one plain', async () => {
    const path = '10000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001/factura.pdf';
    await render(<Markdown text={`Guardado con [la factura](/documentos/${path}); [otra](/documentos/x/y).`} names={[]} />);
    await fireEvent.press(screen.getByText('la factura'));
    expect(mockOpenFile).toHaveBeenCalledWith(path, 'factura.pdf');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('marks headings as headers', async () => {
    await render(<Markdown text="## Título" names={[]} />);
    expect(screen.getByRole('header')).toBeTruthy();
  });

  it('bolds @mentions', async () => {
    await render(<Markdown text="hola @Redes" names={['Redes']} />);
    const node = screen.getByText('@Redes');
    expect(JSON.stringify(node.props.className ?? node.props.style)).toMatch(/semibold|600|bold/);
  });

  it('survives an unclosed marker from a reply still streaming', async () => {
    await render(<Markdown text="**hola" names={[]} />);
    expect(allText()).toContain('hola');
  });

  it('renders nothing for empty text', async () => {
    await render(<Markdown text="" names={[]} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('keeps the text of a table', async () => {
    await render(<Markdown text={'| a | b |\n|---|---|\n| 1 | 2 |'} names={[]} />);
    expect(allText()).toContain('1');
    expect(allText()).toContain('b');
  });

  it('draws a table as rows and columns, without its bars and dashes', async () => {
    await render(<Markdown text={'| Día | Ventas |\n|---|---:|\n| Lunes | **1.240** |\n| Martes | |'} names={[]} />);
    for (const cell of ['Día', 'Ventas', 'Lunes', '1.240', 'Martes']) expect(screen.getByText(cell, { includeHiddenElements: true })).toBeTruthy();
    expect(allText()).not.toMatch(/\||---|\*\*/);
    expect(screen.getByLabelText('Día: Lunes, Ventas: 1.240')).toBeTruthy();
    expect(screen.getByLabelText('Día: Martes, Ventas: —')).toBeTruthy();
    expect(screen.getByText('Ventas', { includeHiddenElements: true })).toHaveStyle({ textAlign: 'right' });
  });

  it('keeps a link in a table one that opens, not swallowed by its row', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await render(<Markdown text={'| Qué |\n|---|\n| [web](https://ghostaff.ai) |'} names={[]} />);
    expect(screen.queryByLabelText(/Qué: web/)).toBeNull();
    await fireEvent.press(screen.getByText('web'));
    expect(open).toHaveBeenCalledWith('https://ghostaff.ai');
    open.mockRestore();
  });

  it.each([
    ['| a | b |\n|---|---|\n| 1 | 2 |', true],
    ['Hola\n\na | b\n:-- | --:\n1 | 2', true],
    ['uno | dos', false],
    ['Título\n---\nmás', false],
    ['```\n| a |\n|---|\n```', false],
  ])('knows whether %j holds a table, which takes the bubble whole', (text, has) => {
    expect(hasTable(text)).toBe(has);
  });

  it('renders headings, quotes, code and rules without leaking markers', async () => {
    await render(<Markdown text={'# Título\n\n> cita\n\n```\ncodigo\n```\n\n---\n\n`x` y _énfasis_'} names={[]} />);
    expect(screen.getByText('Título')).toBeTruthy();
    expect(screen.getByText('cita')).toBeTruthy();
    expect(allText()).not.toMatch(/[#>`_]/);
  });

  describe('a reply that grows', () => {
    const names = ['Redes'];
    const reply = (text: string) => <Markdown text={text} names={names} tail={<></>} />;

    it('does not draw a finished paragraph or list item again as words are added', async () => {
      const { rerender } = await render(reply('Primero\n\n- uno\n- dos'));
      mockSplit.mockClear();
      await rerender(reply('Primero\n\n- uno\n- dos y'));
      expect(mockSplit.mock.calls).toEqual([['dos y']]);
      expect(screen.getByText('dos y')).toBeTruthy();
    });

    it('draws a finished paragraph again when who can be mentioned changes', async () => {
      const { rerender } = await render(<Markdown text={'Hola @Ana\n\nfin'} names={[]} />);
      await rerender(<Markdown text={'Hola @Ana\n\nfin'} names={['Ana']} />);
      expect(screen.getByText('@Ana')).toBeTruthy();
    });

    it.each([
      ['a paragraph', 'Mira [web][r]\n\nfin', '\n\n[r]: https://x.y'],
      ['a list', '- mira [web][r]\n\nfin', '\n\n[r]: https://x.y'],
      ['a quote', '> mira [web][r]\n\nfin', '\n\n[r]: https://x.y'],
      ['a paragraph, defined inside a quote', 'Mira [web][r]\n\nfin', '\n\n> [r]: https://x.y'],
    ])('turns a reference in %s into a link once its address arrives, and back if it goes', async (_, text, definition) => {
      const { rerender } = await render(reply(text));
      expect(screen.queryByRole('link')).toBeNull();
      await rerender(reply(text + definition));
      expect(screen.getByRole('link')).toHaveTextContent('web');
      await rerender(reply(text));
      expect(screen.queryByRole('link')).toBeNull();
    });
  });
});
