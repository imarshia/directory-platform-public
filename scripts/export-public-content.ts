import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  publicContentSnapshotSchema,
  type Listing,
  type Review,
  type ReviewAggregate,
  type PublicContentSnapshot,
} from "@directory/shared";

/**
 * Fetch the published-content snapshot from the admin API (the Cloudflare account) and
 * write it where the Astro build reads it. Runs in GitHub Actions during
 * publishing; the token comes from repository secrets, never from source.
 */
const baseUrl = process.env.ADMIN_EXPORT_BASE_URL;
const token = process.env.CONTENT_EXPORT_TOKEN;
const outputPath =
  process.env.PUBLIC_CONTENT_PATH ??
  "apps/public/src/data/generated/public-content.json";

function assertSafeBaseUrl(value: string): void {
  const url = new URL(value);
  const localHost = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !localHost) {
    console.error("ADMIN_EXPORT_BASE_URL must be https so the export token is never sent in clear text.");
    process.exit(1);
  }
  if (url.username || url.password) {
    console.error("ADMIN_EXPORT_BASE_URL must not contain credentials.");
    process.exit(1);
  }
}

if (!baseUrl || !token) {
  console.error(
    "ADMIN_EXPORT_BASE_URL and CONTENT_EXPORT_TOKEN are required. " +
      "See docs/DEPLOYMENT.md.",
  );
  process.exit(1);
}
assertSafeBaseUrl(baseUrl);


let cursor: string | null = null;
let snapshot: PublicContentSnapshot | null = null;
const listings: Listing[] = [];
const seen = new Set<string>();
const reviews: Review[] = [];
const seenReviews = new Set<string>();
const reviewAggregates: ReviewAggregate[] = [];
const seenAggregates = new Set<string>();

do {
  const url = new URL("/internal/export/public", baseUrl);
  url.searchParams.set("limit", "500");
  if (cursor) url.searchParams.set("cursor", cursor);
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    console.error(`Export failed with HTTP ${response.status}`);
    process.exit(1);
  }
  const page = (await response.json()) as Record<string, unknown>;
  cursor = typeof page.nextCursor === "string" ? page.nextCursor : null;
  const parsed = publicContentSnapshotSchema.parse(page);
  snapshot ??= parsed;
  for (const listing of parsed.listings) {
    if (!seen.has(listing.id)) {
      seen.add(listing.id);
      listings.push(listing);
    }
  }
  for (const review of parsed.reviews) {
    if (!seenReviews.has(review.id)) {
      seenReviews.add(review.id);
      reviews.push(review);
    }
  }
  for (const aggregate of parsed.reviewAggregates) {
    if (!seenAggregates.has(aggregate.listingId)) {
      seenAggregates.add(aggregate.listingId);
      reviewAggregates.push(aggregate);
    }
  }
} while (cursor);

if (!snapshot) throw new Error("Export returned no snapshot");
const finalSnapshot: PublicContentSnapshot = {
  ...snapshot,
  listings,
  reviews,
  reviewAggregates,
};
publicContentSnapshotSchema.parse(finalSnapshot);

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(finalSnapshot, null, 2)}\n`);
console.log(
  `Wrote ${listings.length} listings, ${finalSnapshot.articles.length} articles ` +
    `to ${outputPath}`,
);
