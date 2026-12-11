import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Bank, ChartLineUp, EnvelopeSimple, Icon, Key } from '@/components/icons';
import { BRAND_LOGOS } from '@/lib/brandLogos';
import { keyMaker } from '@/lib/keys';
import { usePalette } from '@/lib/theme';

// A connector's logo on a rounded tile in its brand colour, the way the phone's
// settings draw an app: the mark in white, or in black on a light brand colour.
// One simple-icons doesn't have shows the service's initial on a quiet tile.

/** Relative luminance of a #RRGGBB colour, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = ch.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function ConnectorLogo({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  const logo = BRAND_LOGOS[id];
  const radius = Math.round(size * 0.24);
  // A mailbox is any provider's: an envelope, as a key is a key.
  if (id === 'correo') return <GlyphTile icon={EnvelopeSimple} size={size} />;
  // Banks are any bank's, the way a mailbox is any provider's: a bank's front.
  if (id === 'banco') return <GlyphTile icon={Bank} size={size} />;
  // The brokers have no mark in simple-icons: a rising line, for what they hold.
  if (id === 'traderepublic' || id === 'myinvestor') return <GlyphTile icon={ChartLineUp} size={size} />;
  if (!logo)
    return (
      <View
        accessible={false}
        style={{ width: size, height: size, borderRadius: radius }}
        className="items-center justify-center bg-sunk"
      >
        <Text className="font-display text-ink" style={{ fontSize: size * 0.44 }}>
          {name.charAt(0).toUpperCase()}
        </Text>
      </View>
    );
  const mark = luminance(logo.hex) > 0.55 ? '#000000' : '#FFFFFF';
  const glyph = Math.round(size * 0.55);
  return (
    <View
      accessible={false}
      style={{ width: size, height: size, borderRadius: radius, backgroundColor: logo.hex }}
      className="items-center justify-center"
    >
      <Svg width={glyph} height={glyph} viewBox="0 0 24 24">
        <Path d={logo.path} fill={mark} />
      </Svg>
    </View>
  );
}

/**
 * One of the organisation's keys (Conexiones › Claves, Empresa): its maker's logo when we have it, the maker it
 * was stored with or the one its name says (keyMaker), else a key on a quiet tile.
 */
export function KeyLogo({ maker, name, keyName, size = 40 }: { maker: string | null; name: string; keyName?: string; size?: number }) {
  const id = keyMaker(maker, name, keyName ?? '');
  if (id && BRAND_LOGOS[id]) return <ConnectorLogo id={id} name={name} size={size} />;
  return <GlyphTile icon={Key} size={size} />;
}

/** An icon on a quiet tile, for what has no brand of its own. */
function GlyphTile({ icon, size }: { icon: typeof Key; size: number }) {
  const c = usePalette();
  return (
    <View accessible={false} style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }} className="items-center justify-center bg-sunk">
      <Icon icon={icon} size={Math.round(size * 0.5)} color={c.ink} weight="regular" />
    </View>
  );
}
