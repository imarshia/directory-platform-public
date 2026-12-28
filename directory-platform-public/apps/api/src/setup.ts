// Atomic first-admin creation statements. The user insert only lands
// while the user table is empty, so concurrent setup requests in a single
// D1 batch cannot both create an admin. The account insert is keyed to
// the generated user ID, so the losing request inserts nothing either.
export const SETUP_USER_SQL = `INSERT INTO "user" ("id", "name", "email", "emailVerified", "role", "createdAt", "updatedAt")
       SELECT ?, ?, ?, 1, 'admin', ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM "user")`;

export const SETUP_ACCOUNT_SQL = `INSERT INTO "account" ("id", "userId", "accountId", "providerId", "password", "createdAt", "updatedAt")
       SELECT ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM "user" WHERE "id" = ?)`;
