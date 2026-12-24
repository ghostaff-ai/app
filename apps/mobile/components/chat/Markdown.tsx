import { splitMentions } from '@ghostaff/shared';
import { agentMemoryHref, agentMemoryLink, documentPath, MEMORY_LINK_PREFIX, memoryPath } from '@ghostaff/shared';
import { router } from 'expo-router';
import { Lexer, type Token, type Tokens } from 'marked';
import { Fragment, memo, type ReactNode, useMemo } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { HugText, StampRoom } from '@/components/chat/Bubble';
import { TableGrid } from '@/components/TableGrid';
import { plainLine } from '@/lib/chat';
import { openFile } from '@/lib/openFile';

// An agent's reply, its markdown rendered (team-chat.md, step 5). marked's lexer
// does the parsing; this file draws the tokens as Text and View in NativeWind
// classes. Nothing goes through marked's HTML output. A reply may still be
// streaming, so an unclosed «**» is just text and nothing here throws.
// With `stamp`, the reply ends in the room for its bubble's time (StampRoom): at
// the end of its last line of text, or on a row of its own after a rule.

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

/** Heading text: one step above the body's text-base, whatever the depth. */
const HEADING = 'text-title3 font-semibold';
const BODY = 'text-base leading-6';

/** The only link schemes a reply may open. */
const OPENABLE = /^(https?:|mailto:)/i;

type Tone = 'ink' | 'muted';

function toneClass(tone: Tone): string {
  return tone === 'muted' ? 'text-muted' : 'text-ink';
}

/** A plain run of text, with @mentions in bold. */
function Mentions({ text, names }: { text: string; names: string[] }) {
  return (
    <>
      {splitMentions(text, names).map((s, i) =>
        s.mention ? (
          <Text key={i} className="font-semibold">
            {s.text}
          </Text>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  );
}

function Inline({ tokens, names }: { tokens: Token[]; names: string[] }) {
  return (
    <>
      {tokens.map((t, i) => {
        switch (t.type) {
          case 'strong':
            return (
              <Text key={i} className="font-semibold">
                <Inline tokens={(t as Tokens.Strong).tokens} names={names} />
              </Text>
            );
          case 'em':
            return (
              <Text key={i} className="italic">
                <Inline tokens={(t as Tokens.Em).tokens} names={names} />
              </Text>
            );
          case 'del':
            return (
              <Text key={i} style={{ textDecorationLine: 'line-through' }}>
                <Inline tokens={(t as Tokens.Del).tokens} names={names} />
              </Text>
            );
          case 'codespan':
            return (
              <Text key={i} className="bg-sunk" style={{ fontFamily: MONO }}>
                {(t as Tokens.Codespan).text}
              </Text>
            );
          case 'link': {
            const link = t as Tokens.Link;
            const children = <Inline tokens={link.tokens} names={names} />;
            // A file of the organisation's memory opens in the app (business-brain.md); only a path the memory could hold.
            // So does a file of an agent's own memory (agent-context.md PR 2).
            const agentFile = agentMemoryHref(link.href);
            const inApp = agentFile ? agentMemoryLink(agentFile.agentId, agentFile.path) : link.href.startsWith(MEMORY_LINK_PREFIX) ? memoryPath(link.href) : null;
            if (inApp)
              return (
                <Text key={i} className="text-accent underline" accessibilityRole="link" onPress={() => router.push(agentFile ? inApp : `${MEMORY_LINK_PREFIX}${inApp}`)}>
                  {children}
                </Text>
              );
            // A file sent in the chat that a reply or a note links: its original (direccion-files-everything.md).
            const file = documentPath(link.href);
            if (file)
              return (
                <Text
                  key={i}
                  className="text-accent underline"
                  accessibilityRole="link"
                  // One that no longer opens (deleted from its chat) has nothing to show here; the recuerdo's button says so.
                  onPress={() => void openFile(file, file.slice(file.lastIndexOf('/') + 1)).catch(() => {})}
                >
                  {children}
                </Text>
              );
            // A reply is untrusted: only these schemes open, anything else is plain text.
            if (!OPENABLE.test(link.href)) return <Fragment key={i}>{children}</Fragment>;
            return (
              <Text
                key={i}
                className="text-accent underline"
                accessibilityRole="link"
                // A scheme nobody handles rejects; there is nothing useful to tell the person.
                onPress={() => Linking.openURL(link.href).catch(() => {})}
              >
                {children}
              </Text>
            );
          }
          case 'checkbox':
            // Inside a loose task item the box is inline; the list draws it as the marker.
            return null;
          case 'br':
            return <Fragment key={i}>{'\n'}</Fragment>;
          case 'escape':
          case 'text': {
            const leaf = t as Tokens.Text | Tokens.Escape;
            // A text token may hold inline children (inside a list item); a leaf is plain.
            return 'tokens' in leaf && leaf.tokens ? (
              <Inline key={i} tokens={leaf.tokens} names={names} />
            ) : (
              <Mentions key={i} text={leaf.text} names={names} />
            );
          }
          default:
            // image, html, anything unknown: its source text, so nothing is lost.
            return <Mentions key={i} text={t.raw} names={names} />;
        }
      })}
    </>
  );
}

function Paragraph({
  tokens,
  names,
  tone,
  className = BODY,
  role,
  tail,
  stamp = false,
}: {
  tokens: Token[];
  names: string[];
  tone: Tone;
  className?: string;
  role?: 'header';
  tail?: ReactNode;
  stamp?: boolean;
}) {
  return (
    <HugText hugKey={tokens.map((t) => t.raw).join('')} stamp={stamp} className={`${className} ${toneClass(tone)}`} accessibilityRole={role}>
      <Inline tokens={tokens} names={names} />
      {tail}
      {stamp ? <StampRoom /> : null}
    </HugText>
  );
}

const hasLink = (tokens: Token[]): boolean => tokens.some((t) => t.type === 'link' || ('tokens' in t && !!t.tokens && hasLink(t.tokens)));

/** A table's second line: only bars, dashes and colons. */
const TABLE_RULE = /^[ \t|:-]*-[ \t|:-]*$/m;

/** Whether a reply holds a table, whose columns share the bubble's whole width. */
export const hasTable = (text: string): boolean => text.includes('|') && TABLE_RULE.test(text) && new Lexer().lex(text).some((t) => t.type === 'table');

/** The blocks that count: `space` only separates them, a reference definition draws nothing. */
const drawn = (tokens: Token[]) => tokens.filter((t) => t.type !== 'space' && t.type !== 'def');

/** Whether the last of these blocks ends in a line of text the stamp can sit on (not a rule). */
function endsInText(tokens: Token[]): boolean {
  const last = drawn(tokens).at(-1);
  // A rule, a table or a code block's grey box: the stamp takes a row of its own under it.
  if (!last || last.type === 'hr' || last.type === 'code' || last.type === 'table') return false;
  if (last.type === 'list') {
    const item = (last as Tokens.List).items.at(-1);
    return !!item && endsInText(item.tokens.filter((t) => t.type !== 'checkbox'));
  }
  if (last.type === 'blockquote') return endsInText((last as Tokens.Blockquote).tokens);
  return true;
}

function List({ list, names, tone, stamp = false, linked }: { list: Tokens.List; names: string[]; tone: Tone; stamp?: boolean; linked: boolean }) {
  const start = typeof list.start === 'number' ? list.start : 1;
  return (
    <View>
      {list.items.map((item, i) => {
        // A task item leads with a `checkbox` token; draw it as the marker instead.
        const tokens = item.task ? item.tokens.filter((t) => t.type !== 'checkbox') : item.tokens;
        const marker = item.task ? (item.checked ? '☑' : '☐') : list.ordered ? `${start + i}.` : '•';
        return (
          <View key={i} className={`flex-row ${i > 0 ? 'mt-1' : ''}`}>
            <Text className={`min-w-6 pr-1 ${BODY} ${toneClass(tone)}`}>{marker}</Text>
            {/* Not flex-1: its zero basis measures as nothing in a bubble that sizes to its content, and on iOS
                the bubble shrank to the agent's name with the item one word per line. */}
            <View className="shrink">
              <Blocks tokens={tokens} names={names} tone={tone} tight stamp={stamp && i === list.items.length - 1} linked={linked} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** The blocks that end in a line of text, where a `tail` can follow the last word. */
const ENDS_IN_TEXT = new Set(['paragraph', 'text', 'heading', 'html']);

function Blocks({
  tokens,
  names,
  tone,
  tight = false,
  tail,
  stamp = false,
  linked,
}: {
  tokens: Token[];
  names: string[];
  tone: Tone;
  tight?: boolean;
  tail?: ReactNode;
  stamp?: boolean;
  linked: boolean;
}) {
  // `space` tokens only separate blocks; the gap between blocks is drawn below.
  const blocks = tokens.filter((t) => t.type !== 'space');
  let last = blocks.length - 1;
  while (last >= 0 && blocks[last]!.type === 'def') last--;
  const inline = !!tail && last >= 0 && ENDS_IN_TEXT.has(blocks[last]!.type);
  return (
    <>
      {blocks.map((t, i) => (
        <View key={i} className={i > 0 ? (tight ? 'mt-1' : 'mt-3') : ''}>
          <Block token={t} names={names} tone={tone} tail={inline && i === last ? tail : undefined} stamp={stamp && i === last} linked={linked} />
        </View>
      ))}
      {tail && !inline ? <Text className={BODY}>{tail}</Text> : null}
    </>
  );
}

type BlockProps = { token: Token; names: string[]; tone: Tone; tail?: ReactNode; stamp?: boolean; /** The reply defines links by reference. */ linked: boolean };

/**
 * A growing reply is lexed whole on every word, into new tokens: a block with the same source is drawn as it was.
 * Unless the reply defines links ([r]: https://…): one changes how a block with the same source reads.
 */
const sameBlock = (a: BlockProps, b: BlockProps) =>
  !a.linked &&
  !b.linked &&
  a.token.raw === b.token.raw &&
  a.token.type === b.token.type &&
  a.names === b.names &&
  a.tone === b.tone &&
  a.tail === b.tail &&
  a.stamp === b.stamp;

const Block = memo(function Block({ token: t, names, tone, tail, stamp = false, linked }: BlockProps) {
  switch (t.type) {
    case 'paragraph':
    case 'text': {
      const p = t as Tokens.Paragraph | Tokens.Text;
      return <Paragraph tokens={p.tokens ?? [{ type: 'text', raw: p.raw, text: p.text }]} names={names} tone={tone} tail={tail} stamp={stamp} />;
    }
    case 'heading': {
      const h = t as Tokens.Heading;
      return <Paragraph tokens={h.tokens} names={names} tone={tone} className={HEADING} role="header" tail={tail} stamp={stamp} />;
    }
    case 'list':
      return <List list={t as Tokens.List} names={names} tone={tone} stamp={stamp} linked={linked} />;
    case 'blockquote':
      return (
        <View className="border-l-2 border-line pl-3">
          <Blocks tokens={(t as Tokens.Blockquote).tokens} names={names} tone="muted" stamp={stamp} linked={linked} />
        </View>
      );
    case 'code':
      return (
        <View className="rounded-lg bg-sunk p-3">
          <Text className="text-footnote text-ink" style={{ fontFamily: MONO }} selectable>
            {(t as Tokens.Code).text}
          </Text>
        </View>
      );
    case 'table': {
      const table = t as Tokens.Table;
      const cell = (c: Tokens.TableCell) => <Inline tokens={c.tokens} names={names} />;
      return (
        <TableGrid
          header={table.header.map(cell)}
          rows={table.rows.map((r) => r.map(cell))}
          align={table.align}
          // A row read whole would hide the links in it.
          labels={table.rows.map((r) => (r.some((c) => hasLink(c.tokens)) ? null : r.map((c, j) => `${plainLine(table.header[j]?.text ?? '')}: ${plainLine(c.text) || '—'}`).join(', ')))}
        />
      );
    }
    case 'def':
      // A reference definition ([r]: https://…) is bookkeeping for links, not text.
      return null;
    case 'hr':
      return <View className="h-px bg-line" />;
    default:
      // html, unknown: its raw text as a paragraph, so nothing is lost.
      return <Paragraph tokens={[{ type: 'text', raw: t.raw, text: t.raw.trim() }]} names={names} tone={tone} tail={tail} stamp={stamp} />;
  }
}, sameBlock);

/**
 * An agent's markdown reply in ink. `names` are the @mentionable names, to
 * bold. `tail` follows its last word (the caret while it writes,
 * agent-working-look.md), or goes on a line of its own after a list or code.
 * `stamp`: it ends its bubble, whose time floats.
 */
export function Markdown({ text, names, tail, stamp = false }: { text: string; names: string[]; tail?: ReactNode; stamp?: boolean }): ReactNode {
  const { tokens, linked } = useMemo(() => {
    const lexed = new Lexer().lex(text.trim() ? text : '');
    return { tokens: lexed as Token[], linked: Object.keys(lexed.links).length > 0 };
  }, [text]);
  if (tokens.every((t) => t.type === 'space'))
    return tail || stamp ? (
      <>
        {tail ? <Text className={BODY}>{tail}</Text> : null}
        {stamp ? <StampRoom inline={false} /> : null}
      </>
    ) : null;
  const inText = stamp && endsInText(tokens);
  return (
    <View>
      <Blocks tokens={tokens} names={names} tone="ink" tail={tail} stamp={inText} linked={linked} />
      {stamp && !inText ? <StampRoom inline={false} /> : null}
    </View>
  );
}
