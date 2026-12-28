import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import type { Env } from "../src/env";
import {
  dimensionsWithinLimits,
  imageDimensions,
} from "../src/media";
import {
  isAllowedMutationOrigin,
  isJsonContentType,
  isValidResourceId,
} from "../src/security";
import { assertValidStorageKey } from "../src/storage";

const env = {
  BETTER_AUTH_SECRET: "test-secret-at-least-32-characters-long",
  BETTER_AUTH_URL: "https://directory-admin.example.workers.dev",
  CONTENT_EXPORT_TOKEN: "export-token-0123456789abcdef0123456789",
  ENVIRONMENT: "production",
  DB: {
    prepare: () => ({
      bind: () => ({
        first: async () => ({ count: 1 }),
        run: async () => ({ meta: { changes: 1 } }),
        all: async () => ({ results: [] }),
      }),
    }),
  },
} as unknown as Env;

describe("security headers", () => {
  it("sets restrictive headers and no-store on API responses", async () => {
    const response = await app.request("/api/health", {}, env);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get("strict-transport-security")).toContain(
      "max-age=31536000",
    );
  });
});

describe("public origin CORS", () => {
  it("adds CORS headers to raw Better Auth responses", async () => {
    const corsEnv = {
      ...env,
      PUBLIC_SITE_URL: "https://directory-public.example.workers.dev",
      GOOGLE_CLIENT_ID: "test-client",
      GOOGLE_CLIENT_SECRET: "test-secret",
    } as Env;
    const response = await app.request(
      "/api/auth/ok",
      { headers: { origin: "https://directory-public.example.workers.dev" } },
      corsEnv,
    );
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://directory-public.example.workers.dev",
    );
    expect(response.headers.get("access-control-allow-credentials")).toBe(
      "true",
    );
  });

  it("answers preflight for the pinned public origin", async () => {
    const corsEnv = {
      ...env,
      PUBLIC_SITE_URL: "https://directory-public.example.workers.dev",
    } as Env;
    const response = await app.request(
      "/api/auth/sign-in/social",
      {
        method: "OPTIONS",
        headers: {
          origin: "https://directory-public.example.workers.dev",
          "access-control-request-method": "POST",
        },
      },
      corsEnv,
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://directory-public.example.workers.dev",
    );
  });
});

describe("CSRF origin guard", () => {
  it("rejects cross-site mutations in production", async () => {
    const response = await app.request(
      "/api/admin/publish",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example.com",
          "sec-fetch-site": "cross-site",
        },
        body: "{}",
      },
      env,
    );
    expect(response.status).toBe(403);
  });

  it("rejects non-JSON mutation bodies", async () => {
    const response = await app.request(
      "/api/admin/publish",
      {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      },
      env,
    );
    expect(response.status).toBe(415);
  });

  it("allows only pinned origins", () => {
    const request = new Request("https://admin.example/api", {
      method: "POST",
      headers: { origin: "https://evil.example.com" },
    });
    expect(
      isAllowedMutationOrigin(request, ["https://admin.example"]),
    ).toBe(false);
    expect(isJsonContentType(request)).toBe(false);
  });
});

describe("token strength", () => {
  it("rejects a weak export token even when it matches", async () => {
    const weakEnv = { ...env, CONTENT_EXPORT_TOKEN: "short" } as Env;
    const response = await app.request(
      "/internal/export/public",
      { headers: { authorization: "Bearer short" } },
      weakEnv,
    );
    expect(response.status).toBe(401);
  });
});

describe("identifier and storage key validation", () => {
  it("rejects traversal and injection shapes", () => {
    expect(isValidResourceId("lst_abc123")).toBe(true);
    expect(isValidResourceId("../etc/passwd")).toBe(false);
    expect(isValidResourceId("a b")).toBe(false);
    expect(() => assertValidStorageKey("media/med_abc.png")).not.toThrow();
    expect(() => assertValidStorageKey("../secret.png")).toThrow();
    expect(() => assertValidStorageKey("media/evil.svg")).toThrow();
  });
});

describe("image dimension limits", () => {
  it("reads PNG dimensions and rejects decompression bombs", () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    png.set([... "IHDR"].map((c) => c.charCodeAt(0)), 12);
    const view = new DataView(png.buffer);
    view.setUint32(16, 60000);
    view.setUint32(20, 60000);
    const dimensions = imageDimensions(png, "image/png");
    expect(dimensions).toEqual({ width: 60000, height: 60000 });
    expect(dimensionsWithinLimits(dimensions)).toBe(false);
    expect(dimensionsWithinLimits({ width: 1200, height: 800 })).toBe(true);
    expect(dimensionsWithinLimits(null)).toBe(false);
  });
});

import {
  cleanupExpiredRateLimits,
  consumeRateLimit,
} from "../src/security";

describe("rate limit fail-closed", () => {
  const dbWithCount = (count: number) =>
    ({
      prepare: () => ({
        bind: () => ({ first: async () => ({ count }) }),
      }),
    }) as unknown as D1Database;
  const failingDb = {
    prepare: () => ({
      bind: () => ({
        first: async () => {
          throw new Error("no such table: security_rate_limits");
        },
      }),
    }),
  } as unknown as D1Database;

  it("allows within limit and limits above it", async () => {
    await expect(
      consumeRateLimit(dbWithCount(5), "b", "s", 5, 3600),
    ).resolves.toBe("allowed");
    await expect(
      consumeRateLimit(dbWithCount(6), "b", "s", 5, 3600),
    ).resolves.toBe("limited");
  });

  it("fails closed when D1 errors or table is missing", async () => {
    await expect(
      consumeRateLimit(failingDb, "b", "s", 5, 3600),
    ).resolves.toBe("unavailable");
  });

  it("newsletter returns 503, not success, when rate-limit D1 fails", async () => {
    const response = await app.request(
      "/api/public/newsletter/subscribe",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://arshiasdrl.ir",
        },
        body: JSON.stringify({ email: "a@example.com" }),
      },
      { ...env, DB: failingDb, PUBLIC_SITE_URL: "https://arshiasdrl.ir" } as unknown as Env,
    );
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("service_unavailable");
  });

  it("cleanup deletes only expired rows in bounded batches", async () => {
    const calls: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          run: async () => {
            calls.push([sql, ...args]);
            return { meta: { changes: 3 } };
          },
        }),
      }),
    } as unknown as D1Database;
    await expect(cleanupExpiredRateLimits(db, 1000, 500)).resolves.toBe(3);
    expect(String(calls[0]?.[0])).toContain("expires_at <= ?");
    expect(calls[0]?.slice(1)).toEqual([1000, 500]);
  });
});
