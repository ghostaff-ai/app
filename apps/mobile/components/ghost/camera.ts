// How a live ghost is framed, apart from three.js so the still picture that stands in for it (GhostStage.tsx) can be
// the same size without downloading it.
export const CAMERA = { y: 0.15, distance: 6.2, fov: 40 };

/** How tall the ghost stands on the stage (GhostScene.tsx). */
export const GHOST_HEIGHT = 2.0;

/** The ghost's share of the stage's height at zoom 1: what the camera sees from top to bottom, over the ghost. */
export const GHOST_SHARE = GHOST_HEIGHT / (2 * CAMERA.distance * Math.tan((CAMERA.fov * Math.PI) / 360));

/** How fast a free spin slows: its velocity times e^(-SPIN_DECAY t) (GhostScene.tsx); GhostViewer's `spins` uses it
 * to start one that travels a whole turn. */
export const SPIN_DECAY = 2.5;
