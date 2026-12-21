import { describe, expect, test } from "bun:test";
import { History } from "../history.ts";

interface State {
  value: number;
}

const clone = (state: State): State => ({ value: state.value });

describe("History", () => {
  test("undo and redo restore snapshots", () => {
    const history = new History<State>(clone);
    let state: State = { value: 1 };

    history.push(state);
    state = { value: 2 };
    history.push(state);
    state = { value: 3 };

    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(false);

    const undone = history.undo(state)!;
    expect(undone.value).toBe(2);
    state = undone;
    expect(history.canRedo()).toBe(true);

    const redone = history.redo(state)!;
    expect(redone.value).toBe(3);
    expect(history.canRedo()).toBe(false);
  });

  test("returns null when nothing to undo or redo", () => {
    const history = new History<State>(clone);
    expect(history.undo({ value: 1 })).toBeNull();
    expect(history.redo({ value: 1 })).toBeNull();
  });

  test("push clears the redo stack", () => {
    const history = new History<State>(clone);
    history.push({ value: 1 });
    const undone = history.undo({ value: 2 })!;
    expect(undone.value).toBe(1);
    expect(history.canRedo()).toBe(true);
    history.push({ value: 1 });
    expect(history.canRedo()).toBe(false);
  });

  test("snapshots are isolated from later mutations", () => {
    const history = new History<State>(clone);
    const state: State = { value: 1 };
    history.push(state);
    state.value = 99;
    expect(history.undo(state)!.value).toBe(1);
  });

  test("respects the history limit", () => {
    const history = new History<State>(clone, 2);
    history.push({ value: 1 });
    history.push({ value: 2 });
    history.push({ value: 3 });
    expect(history.undo({ value: 4 })!.value).toBe(3);
    expect(history.undo({ value: 3 })!.value).toBe(2);
    expect(history.undo({ value: 2 })).toBeNull();
  });

  test("clear empties both stacks", () => {
    const history = new History<State>(clone);
    history.push({ value: 1 });
    history.undo({ value: 2 });
    history.clear();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });
});
