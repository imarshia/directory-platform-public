# OWASP ASVS 5.0 Level 2 Checklist (honest status)

Status key: Verified = code plus test or build evidence in this repo.
Partial = control exists but evidence or coverage is incomplete.
Not verified = not evaluated with evidence. Blocked = needs external
action or approval. N/A = not applicable to this architecture.

| Area | Status | Evidence or gap |
| --- | --- | --- |
| Authentication: sign-up disabled, strong secret config | Verified | auth.ts, auth-config tests |
| Authentication: brute-force protection | Partial | D1 rate limit added, needs migration 0007 deploy |
| Authentication: MFA / passkeys | Not verified | not implemented for admin |
| Session: secure HttpOnly cookies, expiry | Partial | Better Auth config; production cookie flags not live-tested |
| Session: revocation and logout | Partial | library behavior, no dedicated test |
| Access control: role separation | Verified | reviews tests, admin middleware |
| Access control: IDOR on own reviews | Verified | reviews tests |
| Input validation: schemas, body limits | Verified | shared and API tests |
| Output encoding: markdown, JSON-LD, React/Astro escaping | Verified | shared tests, layout escaping |
| SQL injection: parameterized queries | Verified | code inspection, no string-built values |
| CSRF: origin and content-type guard | Verified | security tests |
| CORS: pinned origin, no wildcard | Verified | code inspection |
| File upload: signature, size, dimensions, keys | Verified | media and security tests |
| File upload: re-encode, EXIF strip | Not verified | not implemented |
| Cryptography: password hashing by library | Partial | Better Auth scrypt, not independently audited |
| Error handling: no stack or secret leakage | Verified | structured errors and logs |
| Logging: security events | Partial | admin mutations, auth failures; no alerting |
| Headers: CSP, HSTS, frame, referrer | Partial | files updated, not live-verified |
| API: rate limiting | Partial | D1 limits added, migration pending |
| Data protection: secrets server-side only | Verified | code and workflow inspection |
| Build: dependency audit, secret scan | Partial | CI added; 3 moderate transitive findings open |
| Infrastructure: account separation | Verified | wrangler configs, workflows |
| Backup and recovery | Blocked | restore never tested; see backup doc |
| Privacy: review author data minimization | Partial | name only in export; email admin-only |

Full ASVS compliance is NOT claimed. Every Partial, Not verified, and
Blocked row needs the listed evidence before it can move to Verified.
