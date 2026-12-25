// confirmations.test.ts
import { describe, expect, it } from "vitest";
import { confirmations } from "../confirmations";

const TTL = 120_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  return {
    now: () => t,
    set(value: number) { t = value; },
    advance(ms: number) { t += ms; },
  };
}

describe("confirmations", () => {
  it("issues unique UUID tokens", () => {
    const c = confirmations();
    const tokens = new Set(Array.from({ length: 64 }, () => c.issue("s")));
    expect(tokens.size).toBe(64);
    for (const token of tokens) expect(token).toMatch(UUID_RE);
  });

  it("accepts a valid challenge exactly once", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const token = c.issue("delete-account");
    expect(c.consume(token, "delete-account")).toBe(true);
    expect(c.consume(token, "delete-account")).toBe(false);
  });

  it("deletes a known challenge on scope mismatch", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const token = c.issue("login");
    expect(c.consume(token, "LOGIN")).toBe(false);
    // The failed attempt burned the challenge; the right scope now fails too.
    expect(c.consume(token, "login")).toBe(false);
  });

  it("compares scopes exactly (case, whitespace, empty, odd keys)", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);

    const padded = c.issue(" scope ");
    expect(c.consume(padded, "scope")).toBe(false);

    expect(c.consume(c.issue(""), "")).toBe(true);
    expect(c.consume(c.issue("__proto__"), "__proto__")).toBe(true);
    expect(c.consume(c.issue("constructor"), "constructor")).toBe(true);
    expect(c.consume(c.issue("a\nb"), "a\nb")).toBe(true);
  });

  it("scopes are isolated from each other", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const a = c.issue("a");
    const b = c.issue("b");
    expect(c.consume(a, "b")).toBe(false); // burns a
    expect(c.consume(b, "b")).toBe(true);
  });

  it("rejects non-string and unknown tokens without throwing", () => {
    const c = confirmations(() => 0);
    const badTokens: unknown[] = [
      undefined, null, 0, 42, true, {}, [], Symbol("t"), () => {},
    ];
    for (const bad of badTokens) {
      expect(c.consume(bad, "s")).toBe(false);
    }
    expect(c.consume("", "s")).toBe(false);
    expect(c.consume("00000000-0000-4000-8000-000000000000", "s")).toBe(false);
  });

  it("is valid just before 120s and expires exactly at 120s (inclusive)", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);

    const fresh = c.issue("s");
    clock.advance(TTL - 1);
    expect(c.consume(fresh, "s")).toBe(true);

    const edge = c.issue("s");
    clock.advance(TTL);
    expect(c.consume(edge, "s")).toBe(false);

    const later = c.issue("s");
    clock.advance(TTL + 1);
    expect(c.consume(later, "s")).toBe(false);
  });

  it("rejects negative age (clock moved backwards)", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const token = c.issue("s");
    clock.set(clock.now() - 1);
    expect(c.consume(token, "s")).toBe(false);
  });

  it("deletes expired challenges when consumed", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const token = c.issue("s");
    clock.advance(TTL);
    expect(c.consume(token, "s")).toBe(false);
    // Even if the clock were "corrected" back into the window, it stays gone.
    clock.set(clock.now() - TTL);
    expect(c.consume(token, "s")).toBe(false);
  });

  it("retains at most 128 challenges, evicting FIFO", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const tokens = Array.from({ length: 128 }, (_, i) => c.issue(`s${i}`));

    const newest = c.issue("newest"); // 129th issue evicts the oldest
    expect(c.consume(tokens[0], "s0")).toBe(false); // evicted
    expect(c.consume(tokens[1], "s1")).toBe(true); // oldest survivor
    expect(c.consume(tokens[127], "s127")).toBe(true);
    expect(c.consume(newest, "newest")).toBe(true);
  });

  it("eviction is strictly insertion-ordered", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const tokens = Array.from({ length: 129 }, () => c.issue("s"));
    expect(c.consume(tokens[0], "s")).toBe(false);
    for (const token of tokens.slice(1)) {
      expect(c.consume(token, "s")).toBe(true);
    }
  });

  it("does not evict while at or below the cap", () => {
    const clock = fakeClock();
    const c = confirmations(clock.now);
    const tokens = Array.from({ length: 128 }, () => c.issue("s"));

    for (const token of tokens.slice(0, 10)) {
      expect(c.consume(token, "s")).toBe(true);
    }
    const refills = Array.from({ length: 10 }, () => c.issue("s"));

    expect(c.consume(tokens[127], "s")).toBe(true);
    for (const token of refills) {
      expect(c.consume(token, "s")).toBe(true);
    }
  });

  it("instances are independent", () => {
    const clock = fakeClock();
    const a = confirmations(clock.now);
    const b = confirmations(clock.now);
    const token = a.issue("s");
    expect(b.consume(token, "s")).toBe(false);
    expect(a.consume(token, "s")).toBe(true);
  });
});
