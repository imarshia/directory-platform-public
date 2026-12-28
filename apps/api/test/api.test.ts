import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import type { Env } from "../src/env";

// Rate limiting is fail-closed, so tests need a DB whose
// security_rate_limits insert answers a count.
const rateLimitDb = {
  prepare: () => ({
    bind: () => ({
      first: async () => ({ count: 1 }),
      run: async () => ({ meta: { changes: 1 } }),
      all: async () => ({ results: [] }),
    }),
  }),
};

const env = {
  DB: rateLimitDb,
  BETTER_AUTH_SECRET: "test-secret-that-is-long-enough-for-tests",
  CONTENT_EXPORT_TOKEN: "export-token-for-tests-0123456789abcdef",
  SETUP_TOKEN: "setup-token-for-tests-0123456789abcdef",
} as unknown as Env;

describe("api foundation", () => {
  it("serves health", async () => {
    const response = await app.request("/api/health", {}, env);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  it("rejects anonymous export requests", async () => {
    const response = await app.request("/internal/export/public", {}, env);
    expect(response.status).toBe(401);
  });

  it("rejects export requests with a wrong token", async () => {
    const response = await app.request(
      "/internal/export/public",
      { headers: { authorization: "Bearer wrong-token" } },
      env,
    );
    expect(response.status).toBe(401);
  });

  it("rejects setup without the setup token", async () => {
    const response = await app.request(
      "/api/setup/admin",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Admin",
          email: "admin@example.com",
          password: "a-very-long-password",
        }),
      },
      env,
    );
    expect(response.status).toBe(403);
  });

  it("fails safely when the auth secret is missing or weak", async () => {
    for (const secret of [undefined, "too-short"]) {
      const brokenEnv = { ...env, BETTER_AUTH_SECRET: secret } as Env;
      const response = await app.request(
        "/api/auth/sign-in/email",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: "admin@example.com",
            password: "a-very-long-password",
          }),
        },
        brokenEnv,
      );
      expect(response.status).toBe(500);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe("server_misconfigured");
    }
  });

  it("returns JSON 404 for unknown API paths", async () => {
    const response = await app.request("/api/does-not-exist", {}, env);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
  });
});

interface PublishRunRow {
  id: string;
  status: string;
  requestedAt: string;
}

// Minimal in-memory D1 stand-in covering the publish_runs UPDATE
// statements used by /internal/publish-status.
function publishEnv(rows: PublishRunRow[]): Env {
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async run() {
              const [status, , , runId] = args as [
                string,
                string,
                string | null,
                string?,
              ];
              let target: PublishRunRow | undefined;
              if (sql.includes("WHERE id = ?")) {
                target = rows.find((row) => row.id === runId);
              } else {
                target = rows
                  .filter(
                    (row) =>
                      row.status === "requested" ||
                      row.status === "in_progress",
                  )
                  .sort((a, b) =>
                    b.requestedAt.localeCompare(a.requestedAt),
                  )[0];
              }
              if (!target) return { meta: { changes: 0 } };
              target.status = status;
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  return { ...env, DB: db } as unknown as Env;
}

async function reportStatus(
  testEnv: Env,
  body: Record<string, unknown>,
): Promise<Response> {
  return app.request(
    "/internal/publish-status",
    {
      method: "POST",
      headers: {
        authorization: "Bearer export-token-for-tests-0123456789abcdef",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
    testEnv,
  );
}

describe("publish run ID tracking", () => {
  it("updates only the exact run when publishes are queued", async () => {
    const rows: PublishRunRow[] = [
      {
        id: "pub_first",
        status: "in_progress",
        requestedAt: "2026-12-20T10:00:00.000Z",
      },
      {
        id: "pub_second",
        status: "in_progress",
        requestedAt: "2026-12-20T10:01:00.000Z",
      },
    ];
    const testEnv = publishEnv(rows);

    // The older queued run finishes first; the newer one must stay open.
    const first = await reportStatus(testEnv, {
      runId: "pub_first",
      status: "succeeded",
    });
    expect(first.status).toBe(200);
    expect(rows[0]?.status).toBe("succeeded");
    expect(rows[1]?.status).toBe("in_progress");

    const second = await reportStatus(testEnv, {
      runId: "pub_second",
      status: "failed",
    });
    expect(second.status).toBe(200);
    expect(rows[1]?.status).toBe("failed");
  });

  it("never falls back to the latest run for an unknown run ID", async () => {
    const rows: PublishRunRow[] = [
      {
        id: "pub_known",
        status: "in_progress",
        requestedAt: "2026-12-20T10:00:00.000Z",
      },
    ];
    const response = await reportStatus(publishEnv(rows), {
      runId: "pub_unknown",
      status: "succeeded",
    });
    expect(response.status).toBe(404);
    expect(rows[0]?.status).toBe("in_progress");
  });

  it("rejects a callback without a run ID and updates nothing", async () => {
    const rows: PublishRunRow[] = [
      {
        id: "pub_old",
        status: "in_progress",
        requestedAt: "2026-12-20T10:00:00.000Z",
      },
      {
        id: "pub_new",
        status: "requested",
        requestedAt: "2026-12-20T10:05:00.000Z",
      },
    ];
    const response = await reportStatus(publishEnv(rows), {
      status: "succeeded",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("run_id_required");
    expect(rows[0]?.status).toBe("in_progress");
    expect(rows[1]?.status).toBe("requested");
  });
});

// In-memory stand-in for the atomic setup batch: statements run in order
// and the user insert lands only while no user exists, mirroring the
// INSERT ... SELECT ... WHERE NOT EXISTS semantics in D1.
function setupEnv(state: { users: string[]; accounts: string[] }): Env {
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          if (sql.includes("security_rate_limits")) {
            return {
              sql,
              args,
              first: async () => ({ count: 1 }),
            };
          }
          return { sql, args };
        },
      };
    },
    async batch(
      statements: { sql: string; args: unknown[] }[],
    ): Promise<{ meta: { changes: number } }[]> {
      return statements.map(({ sql, args }) => {
        if (sql.includes('INSERT INTO "user"')) {
          if (state.users.length > 0) return { meta: { changes: 0 } };
          state.users.push(String(args[0]));
          return { meta: { changes: 1 } };
        }
        const userId = String(args[1]);
        if (!state.users.includes(userId)) return { meta: { changes: 0 } };
        state.accounts.push(userId);
        return { meta: { changes: 1 } };
      });
    },
  };
  return { ...env, DB: db } as unknown as Env;
}

async function setupAdmin(testEnv: Env, email: string): Promise<Response> {
  return app.request(
    "/api/setup/admin",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-setup-token": "setup-token-for-tests-0123456789abcdef",
      },
      body: JSON.stringify({
        name: "Admin",
        email,
        password: "a-very-long-password",
      }),
    },
    testEnv,
  );
}

describe("initial admin setup", () => {
  it("creates exactly one admin under concurrent setup requests", async () => {
    const state = { users: [] as string[], accounts: [] as string[] };
    const testEnv = setupEnv(state);
    const [first, second] = await Promise.all([
      setupAdmin(testEnv, "one@example.com"),
      setupAdmin(testEnv, "two@example.com"),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(state.users).toHaveLength(1);
    expect(state.accounts).toHaveLength(1);
  });

  it("refuses setup when an admin already exists", async () => {
    const state = { users: ["usr_existing"], accounts: ["usr_existing"] };
    const response = await setupAdmin(setupEnv(state), "new@example.com");
    expect(response.status).toBe(409);
    expect(state.users).toHaveLength(1);
  });
});
