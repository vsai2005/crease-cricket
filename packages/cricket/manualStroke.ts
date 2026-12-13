import type { Handedness, Shot } from './shots';

export type DirectionSector = 'straight' | 'cover' | 'off' | 'back-off' | 'back' | 'fine-leg' | 'leg' | 'on';
export interface BattingDirection { angle: number; sector: DirectionSector }
export type BattingFoot = 'front' | 'back' | 'auto';
export type BattingClip = Shot | 'cut' | 'backdefend';
export type BattingFormat = 'open' | 'test' | 't20' | 'odi';

export const canLeave = (format: BattingFormat): boolean => format !== 't20' && format !== 'odi';

const SECTORS: ReadonlyArray<DirectionSector> = ['straight', 'cover', 'off', 'back-off', 'back', 'fine-leg', 'leg', 'on'];

/** x points to screen right, y up the screen toward the bowler. Positive angles are off side. */
export function battingDirection(x: number, y: number, hand: Handedness = 'right'): BattingDirection {
  const angle = x === 0 && y === 0 ? 0 : Math.atan2(x * (hand === 'left' ? -1 : 1), y) * 180 / Math.PI;
  const sector = SECTORS[(Math.floor((angle + 22.5) / 45) + 8) % 8];
  return { angle: sector === 'straight' ? 0 : angle, sector };
}

export function mapStroke(direction: BattingDirection, foot: BattingFoot, loft: boolean): { shot: Shot; clip: BattingClip; angle: number } {
  const { sector, angle } = direction;
  const offSide = sector === 'cover' || sector === 'off' || sector === 'back-off';
  if (foot === 'back') {
    if (sector === 'straight') return loft ? { shot: 'loft', clip: 'loft', angle } : { shot: 'defend', clip: 'backdefend', angle };
    if (offSide) return { shot: loft ? 'loft' : 'cover', clip: 'cut', angle };
    return { shot: loft ? 'loft' : 'pull', clip: 'pull', angle };
  }
  if (loft) return { shot: 'loft', clip: 'loft', angle };
  if (sector === 'fine-leg' || sector === 'back') return { shot: 'sweep', clip: 'sweep', angle };
  if (sector === 'leg') return { shot: 'pull', clip: 'pull', angle };
  const shot = offSide ? 'cover' : 'straight';
  return { shot, clip: shot, angle };
}
