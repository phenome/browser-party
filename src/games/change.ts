/** Notices that something has to be made again, such as the map for another seed or level. */
export class Change {
  #was = "";
  /** Whether these numbers are others than the last time. */
  to(...numbers: readonly number[]): boolean {
    const name = numbers.join(" "), changed = name !== this.#was;
    this.#was = name;
    return changed;
  }
}
