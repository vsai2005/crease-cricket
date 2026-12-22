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
/** Its first five are the bowlers of bowling.ts, in the order of BOWLERS below; they bat last. */
export const AWAY: Team = {
  name: 'HORIZON XI', short: 'HOR',
  players: [
    { name: 'OKAFOR', number: 23 }, { name: 'VARGA', number: 7 }, { name: 'LINDHOLM', number: 45 }, { name: 'MEHRA', number: 11 },
    { name: 'CASTELL', number: 64 }, { name: 'TOLAN', number: 5 }, { name: 'PRENTIS', number: 31 }, { name: 'OSTERLEY', number: 9 },
    { name: 'KALVIN', number: 77 }, { name: 'DRAVEN', number: 18 }, { name: 'HAVERSHAM', number: 38 },
  ],
};
const BOWLERS = ['R. Okafor', 'D. Varga', 'A. Lindholm', 'T. Mehra', 'J. Castell'];
/** The men of the home side who bowl like them: the last five of its batting order. */
const HOME_BOWLERS = ['K. Vantonge', 'J. Kestrel', 'S. Amari', 'T. Dunmore', 'P. Liskey'];

/** Place in the bowling side of a bowler named in bowling.ts (the first of its bowlers when unknown). */
export const bowlerSlot = (name: string | undefined, team: Team = AWAY) => (team === HOME ? 6 : 0) + Math.max(0, BOWLERS.indexOf(name ?? ''));

/** What a bowler named in bowling.ts is called in this side. The bowling machine keeps its name. */
export function bowlerIn(team: Team, name: string): string {
  const i = BOWLERS.indexOf(name);
  return team === HOME && i >= 0 ? HOME_BOWLERS[i] : name;
}

/** Place in a side's list of the batter at a position in its batting order (0 opens). */
export const batterSlot = (team: Team, position: number) => {
  const n = team.players.length, i = position % n;
  return team === AWAY ? n - 1 - i : i;
};
