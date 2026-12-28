import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import type { Env } from "../src/env";

// Real SQLite (D1 is SQLite) + real Better Auth two-factor flow.
function makeEnv() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  for (const file of readdirSync(new URL("../migrations", import.meta.url)).sort()) {
    sqlite.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  }
  const clean = (args: unknown[]) =>
    args.map((a) => (a === undefined ? null : typeof a === "boolean" ? (a ? 1 : 0) : a)) as never[];
  const statement = (sql: string, args: unknown[] = []): Record<string, unknown> => ({
    bind: (...next: unknown[]) => statement(sql, next),
    async first() {
      return sqlite.prepare(sql).get(...clean(args)) ?? null;
    },
    async all() {
      return { success: true, results: sqlite.prepare(sql).all(...clean(args)), meta: { changes: 0 } };
    },
    async run() {
      const r = sqlite.prepare(sql).run(...clean(args));
      return { success: true, meta: { changes: Number(r.changes) } };
    },
  });
  const DB = {
    prepare: (sql: string) => statement(sql),
    async batch(stmts: { run(): Promise<unknown> }[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
  const env = {
    DB,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    CONTENT_EXPORT_TOKEN: "t".repeat(40),
    SETUP_TOKEN: "s".repeat(40),
    ENVIRONMENT: "test",
    BETTER_AUTH_URL: "https://directory-admin.arshiasdrl.workers.dev",
  } as unknown as Env;
  return { env, sqlite };
}

const BASE = "https://directory-admin.arshiasdrl.workers.dev";
const PASSWORD = "a-very-long-admin-password";

class Jar {
  cookies = new Map<string, string>();
  absorb(res: Response) {
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const pair = line.split(";")[0] ?? "";
      const eq = pair.indexOf("=");
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function call(env: Env, jar: Jar, path: string, body?: unknown) {
  const res = await app.request(
    `${BASE}${path}`,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        cookie: jar.header(),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env,
  );
  jar.absorb(res);
  return res;
}

function totp(secretBase32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of secretBase32.replace(/=+$/, "").toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

describe("admin TOTP MFA (opt-in, no forced enrollment)", () => {
  it("enrolls, verifies, requires second factor, recovery code is single-use", async () => {
    const { env } = makeEnv();
    const jar = new Jar();
    const setup = await call(env, jar, "/api/setup/admin", {
      name: "Admin",
      email: "admin@example.com",
      password: PASSWORD,
    }).catch(() => null);
    expect(setup).not.toBeNull();

    // Setup needs the token header; do it properly if first attempt failed.
    let signIn = await call(env, jar, "/api/auth/sign-in/email", {
      email: "admin@example.com",
      password: PASSWORD,
    });
    if (signIn.status !== 200) {
      const res = await app.request(
        `${BASE}/api/setup/admin`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: BASE,
            "x-setup-token": "s".repeat(40),
          },
          body: JSON.stringify({
            name: "Admin",
            email: "admin@example.com",
            password: PASSWORD,
          }),
        },
        env,
      );
      expect(res.status).toBeLessThan(300);
      signIn = await call(env, jar, "/api/auth/sign-in/email", {
        email: "admin@example.com",
        password: PASSWORD,
      });
    }
    expect(signIn.status).toBe(200);

    // Unenrolled admin reaches admin API: no forced-enrollment gate yet.
    const meBefore = await call(env, jar, "/api/admin/me");
    expect(meBefore.status).toBe(200);
    const meBody = (await meBefore.json()) as { user: { twoFactorEnabled: boolean } };
    expect(meBody.user.twoFactorEnabled).toBe(false);

    // Enroll.
    const enable = await call(env, jar, "/api/auth/two-factor/enable", {
      password: PASSWORD,
    });
    expect(enable.status).toBe(200);
    const { totpURI, backupCodes } = (await enable.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(backupCodes.length).toBeGreaterThan(0);
    const secret = new URL(totpURI).searchParams.get("secret")!;

    // Wrong code rejected.
    const wrong = await call(env, jar, "/api/auth/two-factor/verify-totp", {
      code: "000000" === totp(secret) ? "111111" : "000000",
    });
    expect(wrong.status).toBeGreaterThanOrEqual(400);

    // Correct code verifies enrollment.
    const verify = await call(env, jar, "/api/auth/two-factor/verify-totp", {
      code: totp(secret),
    });
    expect(verify.status).toBe(200);

    // Sign out, sign in again: second factor required, no session yet.
    await call(env, jar, "/api/auth/sign-out", {});
    const jar2 = new Jar();
    const signIn2 = await call(env, jar2, "/api/auth/sign-in/email", {
      email: "admin@example.com",
      password: PASSWORD,
    });
    expect(signIn2.status).toBe(200);
    const body2 = (await signIn2.json()) as { twoFactorRedirect?: boolean };
    expect(body2.twoFactorRedirect).toBe(true);
    const meBlocked = await call(env, jar2, "/api/admin/me");
    expect(meBlocked.status).toBe(401);

    // Recovery code works once.
    const recovery = await call(env, jar2, "/api/auth/two-factor/verify-backup-code", {
      code: backupCodes[0],
    });
    expect(recovery.status).toBe(200);
    const meAfter = await call(env, jar2, "/api/admin/me");
    expect(meAfter.status).toBe(200);

    await call(env, jar2, "/api/auth/sign-out", {});
    const jar3 = new Jar();
    await call(env, jar3, "/api/auth/sign-in/email", {
      email: "admin@example.com",
      password: PASSWORD,
    });
    const reuse = await call(env, jar3, "/api/auth/two-factor/verify-backup-code", {
      code: backupCodes[0],
    });
    expect(reuse.status).toBeGreaterThanOrEqual(400);

    // TOTP path still works (wait for a fresh period: replay protection
    // rejects reusing the enrollment code), then disable.
    await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 500));
    const totpLogin = await call(env, jar3, "/api/auth/two-factor/verify-totp", {
      code: totp(secret),
    });
    expect(totpLogin.status).toBe(200);

    // Regenerating backup codes invalidates the old set.
    const regen = await call(
      env,
      jar3,
      "/api/auth/two-factor/generate-backup-codes",
      { password: PASSWORD },
    );
    expect(regen.status).toBe(200);
    const { backupCodes: newCodes } = (await regen.json()) as {
      backupCodes: string[];
    };
    expect(newCodes.length).toBeGreaterThan(0);
    expect(newCodes).not.toContain(backupCodes[1]);
    await call(env, jar3, "/api/auth/sign-out", {});
    const jar4 = new Jar();
    await call(env, jar4, "/api/auth/sign-in/email", {
      email: "admin@example.com",
      password: PASSWORD,
    });
    const oldCode = await call(
      env,
      jar4,
      "/api/auth/two-factor/verify-backup-code",
      { code: backupCodes[1] },
    );
    expect(oldCode.status).toBeGreaterThanOrEqual(400);
    const newCode = await call(
      env,
      jar4,
      "/api/auth/two-factor/verify-backup-code",
      { code: newCodes[0] },
    );
    expect(newCode.status).toBe(200);

    const disable = await call(env, jar4, "/api/auth/two-factor/disable", {
      password: PASSWORD,
    });
    expect(disable.status).toBe(200);
    const meFinal = await call(env, jar4, "/api/admin/me");
    const finalBody = (await meFinal.json()) as { user: { twoFactorEnabled: boolean } };
    expect(finalBody.user.twoFactorEnabled).toBe(false);
  }, 60_000);
});
