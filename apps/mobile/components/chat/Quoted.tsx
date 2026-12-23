import { aboutLabel, isPhotoType, type QuoteAbout, type QuotePart } from '@ghostaff/shared';
import { Image, Text, View } from 'react-native';
import { FileBadge, usePhotoLink } from '@/components/chat/FileBubble';
import { Camera, ChartBar, FileText, Icon, type IconComponent, Microphone, Play, SealCheck } from '@/components/icons';
import { noteLength, plainLine } from '@/lib/chat';
import { usePalette } from '@/lib/theme';

// A message shown small where another answers it, as in WhatsApp: in the reply's bubble, above the box while
// replying, and pinned. What it carries (a photo, a PDF, an audio, a decision) has its icon and name, then its words.

export type Quoted = Pick<QuotePart, 'kind' | 'text' | 'about'>;

/** Quotes from before `about` still say they were a voice note. */
const aboutOf = (q: Quoted): QuoteAbout | undefined => q.about ?? (q.kind === 'voice' ? { type: 'voice' } : undefined);

const labelOf = (a: QuoteAbout) => `${aboutLabel(a)}${a.durationMs ? ` · ${noteLength(a.durationMs)}` : ''}`;

function iconOf(a: QuoteAbout): IconComponent | null {
  switch (a.type) {
    case 'document':
      return isPhotoType(a.mediaType) ? Camera : FileText;
    case 'voice':
      return Microphone;
    case 'audio':
      return Play;
    case 'blocks':
      return ChartBar;
    case 'decision':
    case 'action':
      return SealCheck;
    default:
      return null;
  }
}

/** All of it on one line: «factura.pdf. ¿La guardas?». */
export function quotedWords(q: Quoted): string {
  const about = aboutOf(q);
  return [about ? labelOf(about) : '', plainLine(q.text)].filter(Boolean).join('. ');
}

/** What the message was, with its icon, then its words; at most two lines in all. */
export function QuotedWhat({ quote, lines, tone = 'theirs' }: { quote: Quoted; lines: 1 | 2; tone?: 'mine' | 'theirs' }) {
  const c = usePalette();
  const about = aboutOf(quote);
  const words = plainLine(quote.text);
  const icon = about ? iconOf(about) : null;
  const ink = tone === 'mine' ? 'text-ink' : 'text-muted';
  return (
    <>
      {about ? (
        <View className="flex-row items-center">
          {icon ? <Icon icon={icon} size={13} color={tone === 'mine' ? c.mineMuted : c.muted} /> : null}
          <Text className={`shrink text-footnote ${ink} ${icon ? 'ml-1' : ''}`} numberOfLines={1}>
            {labelOf(about)}
          </Text>
        </View>
      ) : null}
      {words && !(about && lines === 1) ? (
        <Text className={`text-footnote ${ink}`} numberOfLines={about ? 1 : lines}>
          {words}
        </Text>
      ) : null}
    </>
  );
}

/** At the quote's right end: the photo itself, or the file's kind on its colour. Nothing for the rest. */
export function QuotedPicture({ quote }: { quote: Quoted }) {
  const a = quote.about;
  if (a?.type !== 'document') return null;
  if (isPhotoType(a.mediaType)) return a.path ? <Thumbnail path={a.path} /> : null;
  return (
    <View className="mr-2">
      <FileBadge name={a.name ?? ''} small />
    </View>
  );
}

function Thumbnail({ path }: { path: string }) {
  const { url, failed } = usePhotoLink(path);
  return (
    <View className="self-stretch bg-sunk" style={{ width: 48, minHeight: 48 }}>
      {url ? <Image testID="quote-photo" source={{ uri: url }} onError={failed} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="cover" /> : null}
    </View>
  );
}
