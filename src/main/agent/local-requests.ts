// The built-in model must not be shut down while it answers. The daemon owns its process and
// registers here; the adapter says when a request to it starts and when it is really over.
type Track = () => () => void
let track: Track | null = null

export const trackLocalRequests = (t: Track | null): void => { track = t }

/** A request to the built-in model has started: call what it returns once, when it is over. */
export const localRequest = (): (() => void) => track?.() ?? (() => undefined)
