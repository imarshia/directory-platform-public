import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { SETUP_ACCOUNT_SQL, SETUP_USER_SQL } from "../src/setup";

// Real SQLite integration test (D1 is SQLite): applies the actual auth
// migration, then executes the exact production setup statements the way
// a D1 batch does, inside a transaction. This verifies SQL semantics,
// unlike the mocked D1 tests. Remote D1 behavior remains unverified.
function freshDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  const migration = readFileSync(
    new URL("../migrations/0002_auth.sql", import.meta.url),
    "utf8",
  );
  db.exec(migration);
  // Role column and reviews arrive in 0006; the setup SQL sets role admin.
  db.exec(
    readFileSync(
      new URL("../migrations/0006_reviews.sql", import.meta.url),
      "utf8",
    ).replace(/CREATE TABLE reviews[\s\S]*$/, ""),
  );
  return db;
}

function runSetup(
  db: DatabaseSync,
  userId: string,
  email: string,
): { userChanges: number; accountChanges: number } {
  const now = "2026-12-20T00:00:00.000Z";
  db.exec("BEGIN");
  try {
    const user = db
      .prepare(SETUP_USER_SQL)
      .run(userId, "Admin", email, now, now);
    const account = db
      .prepare(SETUP_ACCOUNT_SQL)
      .run(
        `acc_${userId}`,
        userId,
        userId,
        "credential",
        "hash",
        now,
        now,
        userId,
      );
    db.exec("COMMIT");
    return {
      userChanges: Number(user.changes),
      accountChanges: Number(account.changes),
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

describe("atomic first-admin setup against real SQLite", () => {
  it("creates exactly one admin across sequential competing setups", () => {
    const db = freshDb();
    const first = runSetup(db, "usr_one", "one@example.com");
    const second = runSetup(db, "usr_two", "two@example.com");
    expect(first).toEqual({ userChanges: 1, accountChanges: 1 });
    expect(second).toEqual({ userChanges: 0, accountChanges: 0 });
    const users = db.prepare('SELECT COUNT(*) AS c FROM "user"').get() as {
      c: number;
    };
    const accounts = db
      .prepare('SELECT COUNT(*) AS c FROM "account"')
      .get() as { c: number };
    expect(users.c).toBe(1);
    const role = db.prepare('SELECT "role" FROM "user"').get() as {
      role: string;
    };
    expect(role.role).toBe("admin");
    expect(accounts.c).toBe(1);
  });

  it("refuses setup when a user already exists", () => {
    const db = freshDb();
    runSetup(db, "usr_first", "first@example.com");
    const again = runSetup(db, "usr_second", "second@example.com");
    expect(again.userChanges).toBe(0);
  });
});
