// Written by tools/sounds.mjs: where each sound starts in public/assets/sound (seconds).
export const CROWD_SOUNDS = {
  bed: { at: 0.3, length: 10.2 },
  four: { at: 11, length: 5 },
  fourB: { at: 16.3, length: 5.4 },
  six: { at: 22, length: 6.3 },
  wicket: { at: 28.6, length: 10.1 },
  wave: { at: 39, length: 6.3 },
  applause: { at: 45.6, length: 8.5 },
  ooh: { at: 54.4, length: 2.3 },
  oohB: { at: 57, length: 2.1 },
  aah: { at: 59.4, length: 1.9 },
} as const;
export type CrowdSound = keyof typeof CROWD_SOUNDS;
/** Knocks of a ball on a bat, softest first, each this long. */
export const BAT_KNOCKS = { count: 6, length: 0.24 } as const;
