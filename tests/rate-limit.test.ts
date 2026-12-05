import { describe, expect, it } from "vitest";
import { applyFailure, lockMinutesLeft, LOCK_MINUTES, MAX_LOGIN_FAILURES } from "../src/lib/rate-limit";

describe("login rate limit", () => {
  const t0 = Date.parse("2026-01-01T00:00:00Z");

  it("locks on the 5th failure, not before", () => {
    let st = undefined as ReturnType<typeof applyFailure> | undefined;
    for (let i = 1; i < MAX_LOGIN_FAILURES; i++) {
      st = applyFailure(st, t0 + i * 1000);
      expect(st.lockedUntil).toBeNull();
    }
    st = applyFailure(st, t0 + 10_000);
    expect(st.failures).toBe(MAX_LOGIN_FAILURES);
    expect(lockMinutesLeft(st, t0 + 10_000)).toBe(LOCK_MINUTES);
  });

  it("unlocks after the lock window", () => {
    let st = undefined as ReturnType<typeof applyFailure> | undefined;
    for (let i = 0; i < MAX_LOGIN_FAILURES; i++) st = applyFailure(st, t0 + i);
    expect(lockMinutesLeft(st, t0 + (LOCK_MINUTES * 60 + 1) * 1000)).toBe(0);
  });

  it("forgets stale failures", () => {
    const st = applyFailure(undefined, t0);
    const later = applyFailure(st, t0 + (LOCK_MINUTES * 60 + 5) * 1000);
    expect(later.failures).toBe(1);
  });
});
