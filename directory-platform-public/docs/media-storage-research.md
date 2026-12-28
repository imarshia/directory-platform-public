# Media Storage Research: Zero-Cost Options

Date: 2026-12-21. Research only. No accounts created, no payment info entered,
no architecture changed.

## Current architecture (verified in repo)

- Upload: `POST /api/admin/media` (session protected, signature validation,
  8 MB cap, orphan cleanup on D1 insert failure).
- List/preview/alt/delete: `GET /api/admin/media`,
  `GET /api/admin/media/:id/file`, `PUT`/`DELETE /api/admin/media/:id`
  (delete blocked with 409 while referenced by any listing/article).
- Export: `GET /internal/export/public` (bearer token, published only) and
  `GET /internal/export/media/:id`; `scripts/sync-public-media.ts` copies
  published media into `apps/public/public/media` during GitHub Actions
  publishing, so visitors load images from the Cloudflare account static assets and never
  call the admin API or the storage provider.
- Schema: `media` table (migration 0001) with key column; migration 0005
  renames `r2_key` to `storage_key` (forward-only, local only so far).
- Note: a partial, unreviewed B2 adapter exists locally
  (`apps/api/src/storage.ts`, R2 binding commented out in wrangler.jsonc)
  from a cancelled task. Backblaze B2 is excluded: Iran is not a supported
  country. This code must be generalized to a generic S3 adapter or removed
  before deployment; it is not production-ready as-is.

## Options verified 2026-12-21

### Cloudflare R2
Free: 10 GB-month storage, 1M Class A, 10M Class B, free egress, permanent.
Blocker: activation on the Cloudflare account requires a payment method (verified in
dashboard, $0 due today). Without a card/PayPal it cannot be enabled.
Source: https://developers.cloudflare.com:2053/r2/pricing

### Liara Object Storage (Iran)
Free plan: 2.5 GB, S3-compatible, SSD, unlimited traffic claimed, Iran
location, no foreign payment method (Iranian signup). Paid 20 GB plan exists.
Endpoint/auth: S3 access key + secret via panel (exact endpoint to confirm in
panel/docs at signup). Permanent free plan, not a trial.
Sources: https://liara.ir/products/object-storage/ and Liara blog/Telegram
announcements of the 2.5 GB free plan.

### IranServer Object Storage (Iran)
Free start: 5 GB, S3-compatible, Tehran/Mashhad datacenters, private buckets,
temporary links. Unverified: free plan traffic allowance and duration; FAQ
says after upgrading you cannot return to free, and unpaid renewal deletes
all files after 4 days. Paid Starter 50 GB/100 GB traffic 893,040 Toman/mo.
Source: https://www.iranserver.com/cloud-services/object-storage/

### Sakoo Cloud (Iran)
S3 endpoint https://s3.sakoostorage.ir, region ir-thr-1, path-style.
Docs say no free space: 20,000 Toman/GB-month reserved, download
3,000 Toman/GB, write requests 6,000 Toman/10k, read 600 Toman/10k
(first 10k reads/month free), plus 10% VAT. A blog post mentions one free
1 GB bucket per account, contradicting docs. 100,000 Toman signup credit
after mobile verification is promotional, not permanent free storage.
Sources: https://docs.sakoocloud.ir/storage/storage-buckets ,
https://docs.sakoocloud.ir/storage/storage-s3-compatibility

### IranClaud (Iran, lesser-known)
Claims first 10 GB free, then 2,000 Toman/GB-month; download charged
1,000 Toman/GB (not zero-cost in use); endpoint https://s3.iranclaud.ir.
Provider maturity/trust unverified. Source: https://iranclaud.ir/storage/object

### International free tiers (Iran usability doubtful)
- Supabase Storage: 1 GB, 5 GB egress, 50 MB file cap, projects pause after
  1 week inactivity. https://supabase.com/docs/guides/storage/pricing
- Cloudinary: 25 credits/month shared storage/bandwidth/transforms, no card.
- ImageKit: 3 GB storage, 20 GB bandwidth/month, forever free, hard caps.
- GitHub repo: ideally under 1 GB, strongly under 5 GB; 100 MiB/file block;
  LFS free 10 GiB storage + 10 GiB bandwidth; Releases assets under 2 GiB
  each, no total/bandwidth limit stated. Using GitHub as media storage is
  against its intended use and risks enforcement; repo bloat hurts clones/CI.

## Connectivity tests performed
No accounts created, so no authenticated upload/download/delete test was run.
Unauthenticated HEAD reachability from this VM (not in Iran):
s3.sakoostorage.ir responded 405 in 1.6s, s3.iranclaud.ir 400 in 1.6s
(endpoints alive). Liara endpoint guessed for the test did not respond;
exact endpoint unverified. Cloudflare Workers to Iranian S3 endpoints and
GitHub Actions to Iranian endpoints are UNVERIFIED and must be tested with a
real free account before committing. Mitigation: Actions only talks to the
admin Worker export endpoint in the current design, so Actions never needs
direct access to the Iranian provider. The Worker (Cloudflare edge) to Liara
path is the critical unverified link.

## A. Best zero-cost option
Liara Object Storage free plan (2.5 GB, S3, Iran, unlimited traffic claimed),
behind the existing provider-independent storage interface, with images
converted to WebP on upload. At roughly 300-500 KB per optimized image,
2.5 GB holds about 5,000-8,000 images, enough for launch. IranServer 5 GB
free is larger but its free terms (traffic, duration, deletion policy) are
unclear and riskier.

## B. Actual free limits
See options above. Only Liara and IranServer are permanent-free, Iran-based,
S3-compatible, and require no foreign payment method.

## C. Iran compatibility
Liara/IranServer/Sakoo are Iranian providers, signup and payment in Toman,
data in Iran. Authenticated connectivity from Workers is unverified.

## D. Recommended flow
Admin upload to Worker (auth + signature check + WebP conversion) -> Worker
SigV4 PUT to Liara private bucket -> D1 metadata. Publish: Actions fetches
export + media through Worker, copies into static build, visitors served
from the Cloudflare account. Presigned direct upload is possible later but not needed at
8 MB cap; Worker-mediated upload keeps validation server-side.

## E. Risks
Worker-to-Liara connectivity/latency unverified; free plan terms can change;
2.5 GB ceiling; single-provider dependency (mitigated by S3 interface);
CORS only matters for presigned direct upload, not current flow.

## F. Implementation plan (files)
- apps/api/src/storage.ts: generalize B2 adapter to generic S3 (endpoint,
  region, bucket, keys via secrets STORAGE_*), keep R2 fallback.
- apps/api/src/env.ts, wrangler.jsonc: secret names, remove B2 naming.
- apps/api/src/index.ts: no endpoint changes expected.
- docs/account-b-setup-guide.md: Liara signup/bucket/key steps.
- Tests: mocked S3 PUT/GET/DELETE, error mapping, missing credentials.

## G. Cost
Zero while under 2.5 GB on Liara free plan. No payment method, no billing
commitment. Future cost only if exceeding free capacity (paid plans in
Toman) or if Liara changes free terms.

## H. Recommendation
Suitable as a temporary-to-medium-term zero-cost solution, ready for
implementation after one verification step: Arshia creates the free Liara
account/bucket, and we test Worker-to-Liara PUT/GET/DELETE with test keys
before switching production config.
