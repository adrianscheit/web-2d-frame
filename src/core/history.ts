/**
 * Snapshot-based undo/redo history (pure TypeScript, testable).
 *
 * The caller supplies a clone function so the history never shares mutable
 * references with the live project state.
 */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(
    private readonly clone: (state: T) => T,
    private readonly limit = 100,
  ) {}

  /** Record a state that should be restorable by `undo`. Clears redo stack. */
  push(state: T): void {
    this.past.push(this.clone(state));
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  undo(current: T): T | null {
    const previous = this.past.pop();
    if (previous === undefined) return null;
    this.future.push(this.clone(current));
    return previous;
  }

  redo(current: T): T | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(this.clone(current));
    return next;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}
