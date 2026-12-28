import { readFile } from "node:fs/promises";
import { publicContentSnapshotSchema } from "@directory/shared";

const path =
  process.argv[2] ?? "apps/public/src/data/generated/public-content.json";
const raw = await readFile(path, "utf8");
const snapshot = publicContentSnapshotSchema.parse(JSON.parse(raw));

const published = [
  ...snapshot.listings.filter((l) => l.status !== "published"),
  ...snapshot.articles.filter((a) => a.status !== "published"),
];
const unapproved = snapshot.reviews.filter((r) => r.status !== "approved");
if (unapproved.length > 0) {
  throw new Error("Snapshot contains non-approved reviews");
}
const unapprovedComments = snapshot.articleComments.filter(
  (comment) => comment.status !== "approved",
);
if (unapprovedComments.length > 0) {
  throw new Error("Snapshot contains non-approved article comments");
}
if (published.length > 0) {
  throw new Error("Snapshot contains non-published content");
}

console.log(
  `Content snapshot OK: ${snapshot.listings.length} listings, ` +
    `${snapshot.articles.length} articles, ${snapshot.categories.length} categories, ` +
    `${snapshot.cities.length} cities, ${snapshot.media.length} media.`,
);
