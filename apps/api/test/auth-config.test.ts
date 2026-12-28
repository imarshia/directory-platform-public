import { describe, expect, it } from "vitest";
import { authConfigError } from "../src/auth";
import type { Env } from "../src/env";

const secret = "a-secret-that-is-at-least-32-characters";

function envWith(partial: Partial<Env>): Env {
  return { BETTER_AUTH_SECRET: secret, ...partial } as Env;
}

describe("auth configuration validation", () => {
  it("rejects a missing secret", () => {
    expect(authConfigError({} as Env)).toContain("BETTER_AUTH_SECRET");
  });

  it("rejects a weak secret", () => {
    expect(authConfigError(envWith({ BETTER_AUTH_SECRET: "short" }))).toContain(
      "BETTER_AUTH_SECRET",
    );
  });

  it("rejects an invalid URL", () => {
    expect(
      authConfigError(
        envWith({ ENVIRONMENT: "production", BETTER_AUTH_URL: "not a url" }),
      ),
    ).toContain("not a valid URL");
  });

  it("requires BETTER_AUTH_URL in production", () => {
    expect(authConfigError(envWith({ ENVIRONMENT: "production" }))).toContain(
      "required in production",
    );
  });

  it("rejects an HTTP production URL", () => {
    expect(
      authConfigError(
        envWith({
          ENVIRONMENT: "production",
          BETTER_AUTH_URL: "http://directory-admin.example.workers.dev",
        }),
      ),
    ).toContain("https");
  });

  it("rejects localhost in production even over HTTPS", () => {
    expect(
      authConfigError(
        envWith({
          ENVIRONMENT: "production",
          BETTER_AUTH_URL: "https://localhost:8787",
        }),
      ),
    ).toContain("localhost");
  });

  it("accepts a valid HTTPS production URL", () => {
    expect(
      authConfigError(
        envWith({
          ENVIRONMENT: "production",
          BETTER_AUTH_URL: "https://directory-admin.example.workers.dev",
        }),
      ),
    ).toBeNull();
  });

  it("accepts local development URLs outside production", () => {
    expect(
      authConfigError(envWith({ BETTER_AUTH_URL: "http://localhost:8787" })),
    ).toBeNull();
    expect(authConfigError(envWith({}))).toBeNull();
  });
});
