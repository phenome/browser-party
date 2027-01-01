import { Simulated, type i32 } from "@purrnet/cheetah";

/** In a list of teams, a seat nobody has. */
export const ABSENT = -1;
/** A player who has no team yet. */
export const NO_TEAM = 0;
export const ODD = 1;
export const EVEN = 2;
/** Someone who plays alone is both teams. */
export const BOTH = 3;
/** The controls of someone who is both teams: the first two. Two hands can't do more. */
export const ALONE = 3;
/** The most controls a game has. */
const CONTROLS = 3;

/** What a control takes from a player: their tilt to the side, their tilt forward, or a button. */
export const SIDEWAYS_WAY = 0;
export const FORWARD_WAY = 1;
export const PRESS_WAY = 2;

/**
 * Who holds which control in a round. The players are two teams, each with controls of its own, and a team pushes as
 * hard as its players do on average. A job is the controls a player holds: bit 0 for the first one, and so on.
 */
export class Jobs extends Simulated {
  /** The teams after someone joined or left, by seat. Everyone keeps theirs, unless one team is two players larger. */
  static teams(before: i32[]): i32[] {
    const teams: i32[] = [...before];
    let present: i32 = 0;
    for (const team of teams) if (team !== ABSENT) present++;
    for (let seat: i32 = 0; seat < teams.length; seat++) {
      if (teams[seat] === ABSENT) continue;
      if (present === 1) teams[seat] = BOTH;
      else if (teams[seat] === BOTH) teams[seat] = ODD;
    }
    if (present < 2) return teams;
    for (let seat: i32 = 0; seat < teams.length; seat++) {
      if (teams[seat] === NO_TEAM) teams[seat] = Jobs.size(teams, EVEN) < Jobs.size(teams, ODD) ? EVEN : ODD;
    }
    for (let seat: i32 = teams.length - 1; seat >= 0; seat--) {
      const odd = Jobs.size(teams, ODD);
      const even = Jobs.size(teams, EVEN);
      if (teams[seat] === ODD && odd > even + 1) teams[seat] = EVEN;
      else if (teams[seat] === EVEN && even > odd + 1) teams[seat] = ODD;
    }
    return teams;
  }

  static size(teams: i32[], team: i32): i32 {
    let size: i32 = 0;
    for (const one of teams) if (one === team) size++;
    return size;
  }

  static has(job: i32, control: i32): boolean {
    return job > 0 && (job >> control) % 2 === 1;
  }

  /** What a player gives a control they hold. Who holds several buttons has a half of the screen or
   * a key for each. Who holds a button and a tilt presses both halves at once (src/hands.ts), so any control can be the button. */
  static push(job: i32, control: i32, way: i32, x: number, y: number, left: boolean, right: boolean): number {
    if (way === SIDEWAYS_WAY) return x;
    if (way === FORWARD_WAY) return y;
    if (Jobs.count(job) === 1) return left || right ? 1 : 0;
    return (control === 0 ? left : right) ? 1 : 0;
  }

  /** How many controls a job has. */
  static count(job: i32): i32 {
    let count: i32 = 0;
    for (let c: i32 = 0; c < CONTROLS; c++) if (Jobs.has(job, c)) count++;
    return count;
  }
}
