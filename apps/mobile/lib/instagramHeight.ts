/**
 * How tall Instagram's player is at a width: its header, the post at 4:5 and its row of buttons. It tells its
 * height only to Instagram's own script, so it is worked out here.
 */
export const instagramHeight = (width: number): number => Math.round(54 + width * 1.25 + 150);
