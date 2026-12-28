import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { publicContentSnapshotSchema } from "@directory/shared";

/**
 * Copy published media from storage (through the protected export endpoint) into
 * the public static build, so visitor image views never invoke the admin
 * Worker. Runs in the publishing workflow after export-public-content.
 */
const baseUrl = process.env.ADMIN_EXPORT_BASE_URL;
const token = process.env.CONTENT_EXPORT_TOKEN;
const snapshotPath =
  process.env.PUBLIC_CONTENT_PATH ??
  "apps/public/src/data/generated/public-content.json";
const mediaDir = process.env.PUBLIC_MEDIA_DIR ?? "apps/public/public/media";

const snapshot = publicContentSnapshotSchema.parse(
  JSON.parse(await readFile(snapshotPath, "utf8")),
);

if (snapshot.media.length === 0) {
  console.log("No published media to sync.");
  process.exit(0);
}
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
    "ADMIN_EXPORT_BASE_URL and CONTENT_EXPORT_TOKEN are required to sync media.",
  );
  process.exit(1);
}
assertSafeBaseUrl(baseUrl);


await mkdir(mediaDir, { recursive: true });
for (const media of snapshot.media) {
  if (!/^[A-Za-z0-9_-]+\.(?:jpg|png|webp|avif)$/.test(media.filename)) {
    console.error(`Refusing unsafe media filename: ${media.filename}`);
    process.exit(1);
  }
  const url = new URL(
    `/internal/export/media/${encodeURIComponent(media.id)}`,
    baseUrl,
  );
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    console.error(`Media ${media.id} failed with HTTP ${response.status}`);
    process.exit(1);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 8 * 1024 * 1024) {
    console.error(`Media ${media.id} exceeds the 8 MB limit.`);
    process.exit(1);
  }
  await writeFile(join(mediaDir, basename(media.filename)), bytes);
  console.log(`Synced ${media.filename} (${bytes.length} bytes)`);
}
