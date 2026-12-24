import type { AgentAppearance } from '@ghostaff/shared';
import type { RefObject } from 'react';
import { isE2E } from '@/lib/env';
import type { GhostId } from '@/lib/team';
import { CAMERA } from './camera';
import { GhostCanvas } from './GhostCanvas';
import { GhostScene } from './GhostScene';
import type { SpinState } from './stage';

// The live ghost itself: everything that needs three.js. A phone has it in its bundle (GhostStage.native.tsx); the
// web downloads this file apart, when a ghost is about to be seen (GhostStage.tsx), so nothing else may import it
// (webFirstLoad.test.ts).

export type LiveGhostProps = {
  spin: RefObject<SpinState>;
  ghost: GhostId;
  appearance: AgentAppearance | null;
  name: string | null;
  onMissing?: (words: string | null) => void;
  /** Told when there is a ghost to see on the stage, and when there is none again. */
  onDrawn?: (drawn: boolean) => void;
  active: boolean;
  zoom: number;
  halo: boolean;
};

export function LiveGhost({ active, zoom, ...scene }: LiveGhostProps) {
  return (
    <GhostCanvas frameloop={!active ? 'never' : isE2E ? 'demand' : 'always'} camera={{ position: [0, CAMERA.y, CAMERA.distance / zoom], fov: CAMERA.fov }}>
      <GhostScene {...scene} />
    </GhostCanvas>
  );
}
