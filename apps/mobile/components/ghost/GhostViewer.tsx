import type { AgentAppearance } from '@ghostaff/shared';
import { useEffect, useMemo, useRef } from 'react';
import { PanResponder, View } from 'react-native';
import type { GhostId } from '@/lib/team';
import { GhostStage } from './GhostStage';
import { SPIN_DECAY } from './camera';
import type { SpinState } from './stage';

// A ghost on screen, live: drag sideways to spin it, tap it to make it hop.
// `active` pauses drawing (and the battery cost) when the screen is not shown;
// `zoom` brings the camera closer (2: twice as big), for a small box; `halo`
// draws the soft glow behind it; each time `spins` goes up it turns once round
// on its own, as when a look is saved. In the end-to-end tests' build it draws only
// when something changes: the GL surface is still made (where a release build
// once crashed), but an emulator without a GPU isn't kept busy at 60 frames a
// second, which stalls the test driver's reading of the screen. On the web the
// 3D is downloaded when it is about to be seen, its picture there meanwhile
// (GhostStage.tsx).

const RADIANS_PER_PIXEL = 0.012;

export function GhostViewer({
  ghost,
  appearance = null,
  name = null,
  onMissing,
  active = true,
  zoom = 1,
  halo = false,
  spins = 0,
}: {
  ghost: GhostId;
  /** How it is dressed (agents.appearance); null draws `ghost` as it is. */
  appearance?: AgentAppearance | null;
  /** The agent's name, written on its badge or pocket when it wears one. */
  name?: string | null;
  /** Told what of a dressed look couldn't come, in words, or null once it all has. */
  onMissing?: (words: string | null) => void;
  active?: boolean;
  zoom?: number;
  /** The soft glow behind it: Hoy only. */
  halo?: boolean;
  /** Raised by one, it spins once round (the stage eases its yaw back to a whole turn). */
  spins?: number;
}) {
  const spin = useRef<SpinState>({ yaw: 0, velocity: 0, dragging: false, hopAt: null });
  const startYaw = useRef(0);
  const spun = useRef(spins);
  useEffect(() => {
    if (spins <= spun.current) return;
    spun.current = spins;
    // The stage slows a spin by e^(-SPIN_DECAY t), so a start of SPIN_DECAY × 2π travels one turn.
    spin.current.velocity = SPIN_DECAY * 2 * Math.PI;
  }, [spins]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy), // a vertical drag still scrolls the page
        onPanResponderGrant: () => {
          spin.current.dragging = true;
          spin.current.velocity = 0;
          startYaw.current = spin.current.yaw;
        },
        onPanResponderMove: (_, g) => {
          spin.current.yaw = startYaw.current + g.dx * RADIANS_PER_PIXEL;
        },
        onPanResponderRelease: (_, g) => {
          spin.current.dragging = false;
          if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) spin.current.hopAt = 'now';
          else spin.current.velocity = g.vx * 1000 * RADIANS_PER_PIXEL;
        },
        onPanResponderTerminate: () => {
          spin.current.dragging = false;
        },
      }),
    [],
  );

  return (
    <View style={{ flex: 1 }}>
      <GhostStage spin={spin} ghost={ghost} appearance={appearance} name={name} halo={halo} onMissing={onMissing} active={active} zoom={zoom} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} {...responder.panHandlers} />
    </View>
  );
}
