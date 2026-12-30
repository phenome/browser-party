import { Simulated, type i32 } from "@purrnet/cheetah";

/** In a list of jobs, a seat nobody has. */
export const ABSENT = -1;
/** A player who has no control yet. */
export const NOTHING = 0;

/**
 * Who holds which control in a round. A game has `needed` controls, which always have a holder, and after them `extra`
 * ones, which can go without. A job is the controls a player holds: bit 0 for the first one, and so on.
 */
export class Jobs extends Simulated {
  /**
   * The jobs after someone joined or left, by seat. Everyone keeps theirs, except where a needed control has nobody.
   * `shares` lets players without a control of their own double up.
   */
  static assign(before: i32[], needed: i32, extra: i32, shares: boolean): i32[] {
    const jobs: i32[] = [...before];
    const all: i32 = needed + extra;
    for (let seat: i32 = 0; seat < jobs.length; seat++) {
      if (jobs[seat] !== NOTHING) continue;
      let control: i32 = -1;
      for (let c: i32 = 0; c < needed; c++) if (control < 0 && Jobs.holders(jobs, c) === 0) control = c;
      if (control < 0) {
        // Someone who holds two gives the second one away.
        for (let other: i32 = 0; other < jobs.length; other++) {
          if (control >= 0 || Jobs.count(jobs[other]!) < 2) continue;
          for (let c: i32 = 0; c < needed; c++) if (Jobs.has(jobs[other]!, c)) control = c;
          jobs[other] = jobs[other]! - (1 << control);
        }
      }
      for (let c: i32 = needed; c < all; c++) if (control < 0 && Jobs.holders(jobs, c) === 0) control = c;
      if (control < 0 && shares) control = Jobs.least(jobs, needed);
      if (control >= 0) jobs[seat] = 1 << control;
    }
    for (let c: i32 = 0; c < all; c++) {
      if (Jobs.holders(jobs, c) > 0) continue;
      const helper = Jobs.helper(jobs, needed, all, c);
      if (helper >= 0) jobs[helper] = 1 << c;
      else if (c < needed) {
        for (let seat: i32 = 0; seat < jobs.length; seat++) {
          if (jobs[seat]! > NOTHING && Jobs.holders(jobs, c) === 0) jobs[seat] = jobs[seat]! + (1 << c);
        }
      }
    }
    return jobs;
  }

  static has(job: i32, control: i32): boolean {
    return job > 0 && (job >> control) % 2 === 1;
  }

  /** How many controls a job has. */
  static count(job: i32): i32 {
    let count: i32 = 0;
    for (let c: i32 = 0; c < 4; c++) if (Jobs.has(job, c)) count++;
    return count;
  }

  static holders(jobs: i32[], control: i32): i32 {
    let count: i32 = 0;
    for (const job of jobs) if (Jobs.has(job, control)) count++;
    return count;
  }

  /** The needed control that the fewest hold. */
  static least(jobs: i32[], needed: i32): i32 {
    let least: i32 = 0;
    for (let c: i32 = 1; c < needed; c++) if (Jobs.holders(jobs, c) < Jobs.holders(jobs, least)) least = c;
    return least;
  }

  /** The seat that can take an empty control over: whoever doubles up on another, or for a needed one an extra's holder. */
  static helper(jobs: i32[], needed: i32, all: i32, empty: i32): i32 {
    let found: i32 = -1;
    for (let c: i32 = 0; c < all; c++) {
      if (Jobs.holders(jobs, c) < 2) continue;
      for (let seat: i32 = 0; seat < jobs.length; seat++) if (jobs[seat] === 1 << c) found = seat;
    }
    if (found >= 0 || empty >= needed) return found;
    for (let c: i32 = needed; c < all; c++) {
      for (let seat: i32 = 0; seat < jobs.length; seat++) if (jobs[seat] === 1 << c) found = seat;
    }
    return found;
  }
}
