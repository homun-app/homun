// A yes must go to the request you were reading. When a request goes away, arrives or changes its buttons,
// another one can land under the pointer: for a moment the clicks of the pointer do not count, so the second
// half of a double click never answers what has just taken that place. The keyboard is not concerned.

/** Longer than the usual double click, shorter than reading a request. */
const SETTLE_MS = 700
let moved = -Infinity

export const requestsMoved = (): void => { moved = performance.now() }

/** `detail` is the one of the click: 0 when it comes from the keyboard. */
export const isStrayClick = (detail: number): boolean => detail > 0 && performance.now() - moved < SETTLE_MS
