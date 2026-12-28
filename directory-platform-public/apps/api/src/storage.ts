import type { Env } from "./env";

// Provider-independent media storage. Google Drive is the primary
// provider; the Cloudflare R2 binding remains as a fallback.
// Credentials live only in Worker secrets and are never sent to the
// browser. Storage stays private; all reads go through session-protected
// or token-protected endpoints. Public images are copied into the static
// build at publish time, so visitors never call Drive or this Worker.
// NoDisk WebDAV was dropped 2026-12-21: the Worker could not reach
// gift.nodisk.ir and uploads timed out with 502 after about 20 seconds.

export interface StoredObject {
  body: ReadableStream | ArrayBuffer;
  contentType?: string | undefined;
}

export interface MediaStorage {
  provider: "drive" | "r2";
  put(
    key: string,
    body: ReadableStream | ArrayBuffer,
    contentType: string,
  ): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super("Media storage is not configured.");
    this.name = "StorageNotConfiguredError";
  }
}

export class StorageError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "StorageError";
    this.status = status;
  }
}


async function upstreamError(
  response: Response,
  action: string,
): Promise<StorageError> {
  let snippet = "";
  try {
    snippet = (await response.text()).replace(/\s+/g, " ").slice(0, 300);
  } catch {
    snippet = "";
  }
  return new StorageError(
    response.status,
    `Drive ${action} failed with status ${response.status}.` +
      (snippet ? ` Upstream: ${snippet}` : ""),
  );
}

function r2Storage(bucket: R2Bucket): MediaStorage {
  return {
    provider: "r2",
    async put(key, body, contentType) {
      await bucket.put(key, body as ReadableStream, {
        httpMetadata: { contentType },
      });
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return { body: object.body, contentType: object.httpMetadata?.contentType };
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}

// --- Google Drive via OAuth refresh token ---
// The owner creates an OAuth client in Google Cloud Console, grants the
// drive.file scope once, and stores client id, client secret, and
// refresh token only as Worker secrets, never in chat or in the
// repository. The drive.file scope only covers files this app creates,
// so a manually created folder is not accessible: uploads are app-owned
// files in the Drive root with no parent folder, and the full storage
// key (for example media/med_x.png) is the file name, so key to file
// id mapping is an exact name search. GOOGLE_DRIVE_FOLDER_ID is kept in
// config for compatibility but is unused.

export interface DriveConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId?: string;
}

export function driveConfigFromEnv(env: Env): DriveConfig | null {
  // Dashboard-pasted secrets often carry stray spaces or newlines; a
  // padded client id makes Google answer invalid_client, so trim all
  // values before use.
  const clientId = env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const refreshToken = env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim();
  const folderId = env.GOOGLE_DRIVE_FOLDER_ID?.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    return null;
  }
  return {
    clientId,
    clientSecret,
    refreshToken,
    ...(folderId ? { folderId } : {}),
  };
}

interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
}

export function driveStorage(
  config: DriveConfig,
  fetchFn: typeof fetch = fetch,
): MediaStorage {
  let cachedToken: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
      return cachedToken.value;
    }
    const response = await fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
    if (!response.ok) {
      throw await upstreamError(response, "token exchange");
    }
    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) {
      throw new StorageError(502, "Drive token exchange returned no token.");
    }
    cachedToken = {
      value: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return cachedToken.value;
  }

  async function findFile(key: string): Promise<DriveFile | null> {
    const token = await accessToken();
    const escaped = key.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const query = `name = '${escaped}' and trashed = false`;
    const url =
      "https://www.googleapis.com/drive/v3/files" +
      `?q=${encodeURIComponent(query)}` +
      "&fields=files(id,name,mimeType)&pageSize=1";
    const response = await fetchFn(url, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw await upstreamError(response, "file search");
    }
    const data = (await response.json()) as { files?: DriveFile[] };
    return data.files?.[0] ?? null;
  }

  async function deleteById(id: string, token: string): Promise<void> {
    const response = await fetchFn(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`,
      { method: "DELETE", headers: { authorization: `Bearer ${token}` } },
    );
    if (!response.ok && response.status !== 404) {
      throw await upstreamError(response, "delete");
    }
  }

  return {
    provider: "drive",
    async put(key, body, contentType) {
      const buffer =
        body instanceof ArrayBuffer
          ? body
          : await new Response(body).arrayBuffer();
      const token = await accessToken();
      // Replace any existing file with the same key so re-uploads of a
      // key never leave duplicates behind.
      const existing = await findFile(key);
      if (existing) await deleteById(existing.id, token);

      const boundary = `directory-${crypto.randomUUID()}`;
      const metadata = JSON.stringify({
        name: key,
        mimeType: contentType,
      });
      const head = new TextEncoder().encode(
        `--${boundary}\r\n` +
          "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
          `${metadata}\r\n` +
          `--${boundary}\r\n` +
          `Content-Type: ${contentType}\r\n\r\n`,
      );
      const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
      const payload = new Uint8Array(
        head.length + buffer.byteLength + tail.length,
      );
      payload.set(head, 0);
      payload.set(new Uint8Array(buffer), head.length);
      payload.set(tail, head.length + buffer.byteLength);

      const response = await fetchFn(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": `multipart/related; boundary=${boundary}`,
          },
          body: payload,
        },
      );
      if (!response.ok) {
        throw await upstreamError(response, "upload");
      }
    },
    async get(key) {
      const file = await findFile(key);
      if (!file) return null;
      const token = await accessToken();
      const response = await fetchFn(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
        { method: "GET", headers: { authorization: `Bearer ${token}` } },
      );
      if (response.status === 404) return null;
      if (!response.ok || !response.body) {
        throw await upstreamError(response, "download");
      }
      return {
        body: response.body,
        contentType:
          file.mimeType ??
          response.headers.get("content-type") ??
          undefined,
      };
    },
    async delete(key) {
      const file = await findFile(key);
      if (!file) return;
      const token = await accessToken();
      await deleteById(file.id, token);
    },
  };
}

const STORAGE_KEY_PATTERN = /^media\/[A-Za-z0-9_-]+\.(?:jpg|png|webp|avif)$/;

export function assertValidStorageKey(key: string): void {
  if (!STORAGE_KEY_PATTERN.test(key)) {
    throw new StorageError(400, "Invalid storage key.");
  }
}

export function getMediaStorage(env: Env): MediaStorage {
  const drive = driveConfigFromEnv(env);
  const inner = drive
    ? driveStorage(drive)
    : env.MEDIA
      ? r2Storage(env.MEDIA)
      : null;
  if (!inner) throw new StorageNotConfiguredError();
  return {
    provider: inner.provider,
    async put(key, body, contentType) {
      assertValidStorageKey(key);
      return inner.put(key, body, contentType);
    },
    async get(key) {
      assertValidStorageKey(key);
      return inner.get(key);
    },
    async delete(key) {
      assertValidStorageKey(key);
      return inner.delete(key);
    },
  };
}
