# Threat Model

Date: 2026-12-22. Scope: local codebase inspection only. No production
system was tested or changed.

## Architecture and trust boundaries

- the Cloudflare account (planned, not deployed): Astro static public site on Workers
  Static Assets. Ordinary visits never call the API or D1.
- the Cloudflare account (deployed): admin SPA, Hono API Worker, D1, Better Auth.
- Media: Google Drive through the drive.file scope, credentials only as
  Worker secrets. Published media is copied into the static build.
- Public users: Google sign-in only, for reviews and ratings. Role `user`
  is rejected from every `/api/admin/*` route server-side. Reviews stay
  pending until an admin approves them.
- Publishing: GitHub Actions fetches the protected export with a bearer
  token, builds Astro, deploys static assets to the Cloudflare account.

Boundaries: browser to the Cloudflare account API (cookie session), public origin to
the Cloudflare account API (pinned credentialed CORS for reviews), GitHub Actions to
internal export (bearer token), Worker to Google Drive (OAuth refresh
token), Worker to GitHub dispatch (fine-grained token).

## Assets

Admin account and session, user accounts, D1 content and reviews, media
files, Worker secrets, GitHub secrets, Cloudflare tokens for both
accounts, published static content, SEO integrity of public pages.

## Attackers and scenarios

1. Anonymous internet attacker: brute-force admin login, probe setup and
   internal endpoints, submit review spam, upload attempts, XSS payloads
   in review text.
2. Malicious public user: privilege escalation to admin routes, IDOR on
   other users' reviews, fake ratings, stored XSS through profile name
   or review body.
3. Malicious website: CSRF against the admin session, especially if
   cookies become SameSite=None for cross-origin reviews.
4. Compromised admin content: stored XSS through article Markdown, link
   fields, JSON-LD, redirects.
5. Supply chain: compromised GitHub Action tag, dependency vulnerability,
   leaked token in a commit, untrusted pull request code with secrets.
6. Credential theft: leaked export token, Drive refresh token, GitHub
   token, Cloudflare token, exposed NoDisk app password (historical,
   treated as compromised, no longer used by the code).

## Existing mitigations verified in code

Parameterized D1 queries throughout; Zod validation with body limits;
session role read from D1; public sign-up disabled; atomic one-time
first-admin setup; image signature validation with generated storage
keys; media reference protection; approved-only review export; exact
publish run ID callbacks; fail-fast publishing secrets; account
separation; no wildcard CORS.

## Gaps addressed in this pass

See security-audit.md. Remaining gaps: no MFA for the admin password
account, no Cloudflare Access in front of the admin, GitHub Actions
pinned by tag rather than commit SHA, no verified backup restore,
image re-encoding and EXIF stripping not implemented in Workers.
