/** The two sides. All names and colours are invented for this game. */
export interface Team { name: string; short: string; players: readonly { name: string; number: number }[] }

export const HOME: Team = {
  name: 'CREASE XI', short: 'CRE',
  players: [
    { name: 'RAYDEN', number: 10 }, { name: 'MARLOWE', number: 22 }, { name: 'TESSIER', number: 4 }, { name: 'OKORO', number: 17 },
    { name: 'BRANDT', number: 33 }, { name: 'SOREL', number: 8 }, { name: 'VANTONGE', number: 51 }, { name: 'KESTREL', number: 27 },
    { name: 'AMARI', number: 14 }, { name: 'DUNMORE', number: 66 }, { name: 'LISKEY', number: 2 },
  ],
};
/** The first five are the bowlers of bowling.ts, in the order of BOWLERS below. */
export const AWAY: Team = {
  name: 'HORIZON XI', short: 'HOR',
  players: [
    { name: 'OKAFOR', number: 23 }, { name: 'VARGA', number: 7 }, { name: 'LINDHOLM', number: 45 }, { name: 'MEHRA', number: 11 },
    { name: 'CASTELL', number: 64 }, { name: 'TOLAN', number: 5 }, { name: 'PRENTIS', number: 31 }, { name: 'OSTERLEY', number: 9 },
    { name: 'KALVIN', number: 77 }, { name: 'DRAVEN', number: 18 }, { name: 'HAVERSHAM', number: 38 },
  ],
};
const BOWLERS = ['R. Okafor', 'D. Varga', 'A. Lindholm', 'T. Mehra', 'J. Castell'];

/** Place in the bowling side of a bowler named in bowling.ts (0 when unknown). */
export const bowlerSlot = (name: string | undefined) => Math.max(0, BOWLERS.indexOf(name ?? ''));
