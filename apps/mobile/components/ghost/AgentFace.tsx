import { type AgentAppearance, type GhostPart, type PictureBox, wornOf } from '@ghostaff/shared';
import { Animated, Image, type ImageSourcePropType, type StyleProp, View, type ViewStyle } from 'react-native';
import { useGhostPartsKnown } from '@/lib/hooks/useGhostParts';
import { GHOSTS, type GhostId } from '@/lib/team';
import { DRESSED_BASE_BOX, DRESSED_BASE_HAPPY, DRESSED_BASE_PICTURE, partPictureUri } from '@/lib/team/parts';

// An agent's ghost wherever it is small (cards, chat, Equipo, the deck): a picture, never the live 3D. An undressed
// agent is its own ghost's picture, as always. A dressed one (agents.appearance, ghost-creator.md) is layers stacked
// in one frame: the bare base's picture (bundled), then the picture of each part it wears (downloaded from the
// bucket, scripts/ghost-stills.mjs), the head's over the body's. The whole outfit fits the box, so a tall hat makes the
// ghost a little smaller, as the six ghosts' pictures fit their props. A part without a picture, or one still to come,
// leaves the base without it. `happy` fades in the smiling eyes (GlowingGhost's answered card, the working face).

type Props = {
  ghost: GhostId;
  /** How it is dressed; null or left out, its own ghost. */
  appearance?: AgentAppearance | null;
  size: number;
  /** 0 to 1: how much the smiling eyes show over the plain ones. */
  happy?: Animated.Value | Animated.AnimatedInterpolation<number> | number;
  /**
   * `outfit` (the default) fits everything it wears in the box; `base` fits the bare base, what it wears reaching
   * outside, to stand exactly where the live ghost will be drawn (GhostStage's still).
   */
  fit?: 'outfit' | 'base';
  testID?: string;
  happyTestID?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export function AgentFace(props: Props) {
  return props.appearance ? <DressedFace {...props} appearance={props.appearance} /> : <OwnFace {...props} />;
}

function OwnFace({ ghost, size, happy, testID = 'agent-ghost', happyTestID = 'happy-ghost', accessibilityLabel, style }: Props) {
  const picture = (
    <Image
      testID={testID}
      source={GHOSTS[ghost].picture}
      style={happy === undefined ? [{ width: size, height: size }, style as object] : { width: size, height: size }}
      resizeMode="contain"
      accessibilityLabel={accessibilityLabel}
      accessibilityIgnoresInvertColors
    />
  );
  if (happy === undefined) return picture;
  return (
    <View style={[{ width: size, height: size }, style]}>
      {picture}
      <Animated.Image
        testID={happyTestID}
        source={GHOSTS[ghost].happy}
        style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, opacity: happy }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

/** One picture of a dressed ghost, in the bare base's frame. */
export type FaceLayer = { key: string; source: ImageSourcePropType; box: PictureBox };

/** What a dressed ghost's picture stacks, bottom first: the base, then each worn part's picture, the head's last. */
export function dressedLayers(appearance: AgentAppearance, parts: readonly GhostPart[]): FaceLayer[] {
  const worn = wornOf(appearance, parts).sort((a, b) => Number(a.slot === 'head') - Number(b.slot === 'head'));
  return [
    { key: 'base', source: DRESSED_BASE_PICTURE, box: DRESSED_BASE_BOX },
    // `?? null`: a list kept from a build before pictures has none on its parts.
    ...worn.flatMap(({ part }) => {
      const picture = part.picture ?? null;
      return picture ? [{ key: picture.file, source: { uri: partPictureUri(picture.file) }, box: picture.box }] : [];
    }),
  ];
}

/** Where each layer goes in a box of `size`: the outfit's (or the bare base's) frame fit and centred in it. */
export function placeLayers(layers: readonly FaceLayer[], size: number, fit: 'outfit' | 'base') {
  const framed = fit === 'base' ? [DRESSED_BASE_BOX] : layers.map((l) => l.box);
  const x0 = Math.min(...framed.map((b) => b[0]));
  const y0 = Math.min(...framed.map((b) => b[1]));
  const w = Math.max(...framed.map((b) => b[0] + b[2])) - x0;
  const h = Math.max(...framed.map((b) => b[1] + b[3])) - y0;
  const scale = size / Math.max(w, h);
  const left = (size - w * scale) / 2;
  const top = (size - h * scale) / 2;
  return layers.map((l) => ({
    ...l,
    style: { position: 'absolute' as const, left: left + (l.box[0] - x0) * scale, top: top + (l.box[1] - y0) * scale, width: l.box[2] * scale, height: l.box[3] * scale },
  }));
}

function DressedFace({ appearance, size, happy, fit = 'outfit', testID = 'agent-ghost', happyTestID = 'happy-ghost', accessibilityLabel, style }: Props & { appearance: AgentAppearance }) {
  const parts = useGhostPartsKnown();
  const placed = placeLayers(dressedLayers(appearance, parts), size, fit);
  const base = placed[0]!;
  return (
    <View
      testID={testID}
      style={[{ width: size, height: size, overflow: fit === 'outfit' ? 'hidden' : 'visible' }, style]}
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
    >
      <Image source={base.source} style={base.style} accessibilityIgnoresInvertColors />
      {happy !== undefined ? (
        <Animated.Image testID={happyTestID} source={DRESSED_BASE_HAPPY} style={[base.style, { opacity: happy }]} accessibilityIgnoresInvertColors />
      ) : null}
      {placed.slice(1).map((l) => (
        <Image key={l.key} testID={`face-part-${l.key}`} source={l.source} style={l.style} accessibilityIgnoresInvertColors />
      ))}
    </View>
  );
}
