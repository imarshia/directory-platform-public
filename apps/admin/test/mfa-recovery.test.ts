import { describe, expect, it } from "vitest";
import {
  normalizeBackupCode,
  secondFactorErrorMessage,
} from "../src/lib/mfa-recovery";

describe("normalizeBackupCode", () => {
  it("keeps an exact code unchanged, case included", () => {
    expect(normalizeBackupCode("AbCdE-123xY")).toBe("AbCdE-123xY");
  });
  it("inserts the dash for 10 characters without one", () => {
    expect(normalizeBackupCode("AbCdE123xY")).toBe("AbCdE-123xY");
  });
  it("removes internal and surrounding spaces", () => {
    expect(normalizeBackupCode("  AbCdE - 123xY ")).toBe("AbCdE-123xY");
    expect(normalizeBackupCode("AbCdE 123xY")).toBe("AbCdE-123xY");
  });
  it("does not guess case or fix wrong lengths", () => {
    expect(normalizeBackupCode("abcde-123xy")).toBe("abcde-123xy");
    expect(normalizeBackupCode("short")).toBe("short");
  });
});

describe("secondFactorErrorMessage", () => {
  it("distinguishes invalid code, lockout and expired challenge", () => {
    const invalid = secondFactorErrorMessage(401, "INVALID_BACKUP_CODE", true);
    const locked = secondFactorErrorMessage(
      400,
      "ACCOUNT_TEMPORARILY_LOCKED",
      true,
    );
    const expired = secondFactorErrorMessage(
      401,
      "INVALID_TWO_FACTOR_COOKIE",
      true,
    );
    expect(invalid).toContain("XXXXX-XXXXX");
    expect(locked).toContain("قفل");
    expect(expired).toContain("از اول");
    expect(new Set([invalid, locked, expired]).size).toBe(3);
  });
  it("maps rate limiting", () => {
    expect(secondFactorErrorMessage(429, undefined, false)).toContain("صبر");
  });
});
