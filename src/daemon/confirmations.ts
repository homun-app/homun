// confirmations.ts
import { randomUUID } from "node:crypto";

/** A challenge is expired when its age is >= this, or negative. */
const TTL_MS = 120_000;
/** At most this many challenges are retained; excess is evicted FIFO. */
const MAX_CHALLENGES = 128;

interface Challenge {
  readonly scope: string;
  readonly issuedAt: number;
}

export interface ConfirmationChallenges {
  /** Register a challenge for an opaque `scope` and return its token. */
  issue(scope: string): string;
  /**
   * Single-use check. A known token is always deleted, even on scope
   * mismatch or expiry. Returns true only for a live, matching challenge.
   */
  consume(token: unknown, scope: string): boolean;
}

export function confirmations(now: () => number = Date.now): ConfirmationChallenges {
  const challenges = new Map<string, Challenge>();

  function issue(scope: string): string {
    const token = randomUUID();
    challenges.set(token, { scope, issuedAt: now() });
    // Map preserves insertion order: drop the oldest beyond the cap.
    while (challenges.size > MAX_CHALLENGES) {
      const oldest = challenges.keys().next().value;
      if (oldest === undefined) break;
      challenges.delete(oldest);
    }
    return token;
  }

  function consume(token: unknown, scope: string): boolean {
    if (typeof token !== "string") return false;
    const challenge = challenges.get(token);
    if (challenge === undefined) return false;

    // Known tokens are removed unconditionally, matched or not.
    challenges.delete(token);

    const age = now() - challenge.issuedAt;
    // Expired at exactly 120s, after 120s, or if the clock ran backwards.
    if (age < 0 || age >= TTL_MS) return false;

    // Opaque, exact comparison only.
    return challenge.scope === scope;
  }

  return { issue, consume };
}
