import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import { D1Dialect } from "kysely-d1";
import type { Env } from "./env";

/**
 * Better Auth on D1 through the built-in Kysely adapter (SQLite dialect).
 * Email/password sign-up stays disabled; the first admin is created
 * through the guarded one-time setup endpoint. Public users may sign in
 * with Google (only when GOOGLE_CLIENT_ID/SECRET are set) to leave
 * reviews. They get role "user" and are rejected from /api/admin/*.
 * A fresh instance is created per request because the D1
 * binding comes from the request environment.
 */
/**
 * Fail safely when production auth configuration is missing. Without a
 * strong secret, Better Auth must not run at all; callers turn this into a
 * clear 500 instead of a broken or insecure sign-in.
 */
export function authConfigError(env: Env): string | null {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    return "BETTER_AUTH_SECRET is missing or shorter than 32 characters.";
  }
  const production = env.ENVIRONMENT === "production";
  if (!env.BETTER_AUTH_URL) {
    // Production must pin its origin explicitly; only local development
    // may derive it from the request.
    return production ? "BETTER_AUTH_URL is required in production." : null;
  }
  let url: URL;
  try {
    url = new URL(env.BETTER_AUTH_URL);
  } catch {
    return "BETTER_AUTH_URL is not a valid URL.";
  }
  const localHost =
    url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (production && localHost) {
    return "BETTER_AUTH_URL must not point to localhost in production.";
  }
  if (url.protocol !== "https:" && !(localHost && !production)) {
    return "BETTER_AUTH_URL must be an https URL.";
  }
  return null;
}

export function googleLoginEnabled(env: Env): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

export function publicSiteOrigin(env: Env): string | null {
  if (!env.PUBLIC_SITE_URL) return null;
  try {
    const url = new URL(env.PUBLIC_SITE_URL);
    const localHost =
      url.hostname === "localhost" || url.hostname === "127.0.0.1";
    // A misconfigured public origin must never widen CORS or trusted
    // origins to an insecure or credential-bearing URL.
    if (url.username || url.password) return null;
    if (url.protocol !== "https:" && !(localHost && env.ENVIRONMENT !== "production")) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function createAuth(env: Env) {
  const publicOrigin = publicSiteOrigin(env);
  const trustedOrigins = [
    ...(env.BETTER_AUTH_URL ? [new URL(env.BETTER_AUTH_URL).origin] : []),
    ...(publicOrigin ? [publicOrigin] : []),
  ];
  return betterAuth({
    database: {
      dialect: new D1Dialect({ database: env.DB }),
      type: "sqlite",
    },
    secret: env.BETTER_AUTH_SECRET,
    ...(env.BETTER_AUTH_URL ? { baseURL: env.BETTER_AUTH_URL } : {}),
    // Admin SPA is same-origin; the public site is one pinned extra origin
    // for review sign-in. No wildcard origins.
    ...(trustedOrigins.length > 0 ? { trustedOrigins } : {}),
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          // Role is server-owned; clients can never set it at sign-up.
          input: false,
        },
      },
    },
    ...(googleLoginEnabled(env)
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID!.trim(),
              clientSecret: env.GOOGLE_CLIENT_SECRET!.trim(),
            },
          },
        }
      : {}),
    plugins: [
      // TOTP MFA for the admin. Enrollment is opt-in in this stage:
      // no forced-enrollment gate on /api/admin/* yet. Once a user
      // enrolls and verifies, Better Auth requires the second factor
      // (or a single-use recovery code) at sign-in. Public Google
      // users never enroll and are untouched.
      twoFactor({ issuer: "Directory Admin" }),
    ],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      // D1-backed so limits survive isolate recycling. Requires migration
      // 0007 (rateLimit table) in the same deploy.
      storage: "database",
      window: 60,
      max: 30,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/two-factor/verify-totp": { window: 60, max: 5 },
        "/two-factor/verify-backup-code": { window: 60, max: 5 },
      },
    },
    advanced: {
      useSecureCookies: true,
      // The public site lives on another origin, so its credentialed
      // review calls need SameSite=None. Only when a public origin is
      // configured; Better Auth origin checks still guard CSRF.
      ...(publicOrigin
        ? {
            defaultCookieAttributes: {
              sameSite: "none" as const,
              secure: true,
              httpOnly: true,
            },
          }
        : {}),
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
