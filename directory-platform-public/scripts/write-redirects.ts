// Writes Cloudflare _redirects from the exported snapshot so managed
// redirects ship with the static build. Run after export:content.
import { readFileSync, writeFileSync } from "node:fs";
import { publicContentSnapshotSchema } from "@directory/shared";

const snapshot = publicContentSnapshotSchema.parse(
  JSON.parse(
    readFileSync("apps/public/src/data/generated/public-content.json", "utf8"),
  ),
);
const lines = snapshot.redirects.map(
  (r) => `${r.fromPath} ${r.toPath} ${r.statusCode}`,
);
writeFileSync(
  "apps/public/public/_redirects",
  lines.length ? `${lines.join("\n")}\n` : "",
);
console.log(`Wrote ${lines.length} redirects.`);
