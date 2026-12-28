import { describe, expect, it, vi } from "vitest";
import {
  driveConfigFromEnv,
  driveStorage,
  getMediaStorage,
  StorageError,
  StorageNotConfiguredError,
  type DriveConfig,
} from "../src/storage";
import type { Env } from "../src/env";

const config: DriveConfig = {
  clientId: "test-client-id",
  clientSecret: "test-client-secret",
  refreshToken: "test-refresh-token",
  folderId: "folder-123",
};

type Call = [string, RequestInit];

function mockFetch(...responses: Response[]) {
  let index = 0;
  return vi.fn(async () => {
    const response = responses[Math.min(index, responses.length - 1)];
    index += 1;
    return response;
  }) as unknown as typeof fetch & { mock: { calls: Call[] } };
}

function tokenResponse() {
  return new Response(
    JSON.stringify({ access_token: "access-1", expires_in: 3600 }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function searchResponse(files: { id: string; name: string; mimeType?: string }[]) {
  return new Response(JSON.stringify({ files }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("Google Drive storage adapter", () => {
  it("exchanges refresh token then uploads multipart with key as name", async () => {
    const fetchFn = mockFetch(
      tokenResponse(),
      searchResponse([]),
      new Response(JSON.stringify({ id: "file-1" }), { status: 200 }),
    );
    const storage = driveStorage(config, fetchFn);
    await storage.put(
      "media/med_1.png",
      new Uint8Array([1, 2, 3]).buffer,
      "image/png",
    );
    const calls = fetchFn.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[0]![0]).toBe("https://oauth2.googleapis.com/token");
    expect(String(calls[0]![1].body)).toContain("grant_type=refresh_token");
    expect(String(calls[0]![1].body)).toContain(
      "refresh_token=test-refresh-token",
    );
    expect(calls[1]![0]).toContain("https://www.googleapis.com/drive/v3/files?q=");
    expect(decodeURIComponent(calls[1]![0])).toContain(
      "name = 'media/med_1.png'",
    );
    expect(decodeURIComponent(calls[1]![0])).not.toContain("in parents");
    expect(calls[2]![0]).toBe(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
    );
    expect(calls[2]![1].method).toBe("POST");
    const headers = calls[2]![1].headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer access-1");
    expect(headers["content-type"]).toContain("multipart/related; boundary=");
    const payload = new TextDecoder().decode(calls[2]![1].body as Uint8Array);
    expect(payload).toContain('"name":"media/med_1.png"');
    expect(payload).not.toContain('"parents"');
  });

  it("replaces existing same-key file and caches the access token", async () => {
    const fetchFn = mockFetch(
      tokenResponse(),
      searchResponse([{ id: "old-1", name: "media/med_1.png" }]),
      new Response(null, { status: 204 }),
      new Response(JSON.stringify({ id: "new-1" }), { status: 200 }),
      searchResponse([]),
      new Response(JSON.stringify({ id: "new-2" }), { status: 200 }),
    );
    const storage = driveStorage(config, fetchFn);
    await storage.put("media/med_1.png", new ArrayBuffer(1), "image/png");
    await storage.put("media/med_2.png", new ArrayBuffer(1), "image/png");
    const calls = fetchFn.mock.calls;
    expect(calls.filter((c) => c[0].includes("oauth2"))).toHaveLength(1);
    expect(calls[2]![0]).toBe(
      "https://www.googleapis.com/drive/v3/files/old-1",
    );
    expect(calls[2]![1].method).toBe("DELETE");
  });

  it("GET finds file then downloads media; missing maps to null", async () => {
    const ok = driveStorage(
      config,
      mockFetch(
        tokenResponse(),
        searchResponse([
          { id: "file-9", name: "media/med_1.png", mimeType: "image/png" },
        ]),
        new Response(new Uint8Array([9]), { status: 200 }),
      ),
    );
    const object = await ok.get("media/med_1.png");
    expect(object?.contentType).toBe("image/png");

    const missing = driveStorage(
      config,
      mockFetch(tokenResponse(), searchResponse([])),
    );
    expect(await missing.get("media/nope.png")).toBeNull();
  });

  it("DELETE removes found file and tolerates missing", async () => {
    const fetchFn = mockFetch(
      tokenResponse(),
      searchResponse([{ id: "file-9", name: "media/med_1.png" }]),
      new Response(null, { status: 204 }),
    );
    await driveStorage(config, fetchFn).delete("media/med_1.png");
    expect(fetchFn.mock.calls[2]![1].method).toBe("DELETE");

    await driveStorage(
      config,
      mockFetch(tokenResponse(), searchResponse([])),
    ).delete("media/nope.png");
  });

  it("escapes single quotes in the search query", async () => {
    const fetchFn = mockFetch(tokenResponse(), searchResponse([]));
    await driveStorage(config, fetchFn).get("media/a'b.png");
    expect(decodeURIComponent(fetchFn.mock.calls[1]![0])).toContain(
      "name = 'media/a\\'b.png'",
    );
  });

  it("maps failures to StorageError with status", async () => {
    const tokenFail = driveStorage(
      config,
      mockFetch(new Response("denied", { status: 400 })),
    );
    await expect(tokenFail.get("media/x.png")).rejects.toMatchObject({
      status: 400,
    });

    const uploadFail = driveStorage(
      config,
      mockFetch(
        tokenResponse(),
        searchResponse([]),
        new Response("denied", { status: 403 }),
      ),
    );
    await expect(
      uploadFail.put("media/x.png", new ArrayBuffer(1), "image/png"),
    ).rejects.toBeInstanceOf(StorageError);
  });
});

describe("storage provider selection", () => {
  const base = {} as Env;
  const driveEnv = {
    ...base,
    GOOGLE_DRIVE_CLIENT_ID: config.clientId,
    GOOGLE_DRIVE_CLIENT_SECRET: config.clientSecret,
    GOOGLE_DRIVE_REFRESH_TOKEN: config.refreshToken,
    GOOGLE_DRIVE_FOLDER_ID: config.folderId,
  } as Env;

  it("throws storage_not_configured when nothing is configured", () => {
    expect(() => getMediaStorage(base)).toThrow(StorageNotConfiguredError);
  });

  it("requires the three OAuth Drive secrets; partial falls through", () => {
    const partial = {
      ...base,
      GOOGLE_DRIVE_CLIENT_ID: config.clientId,
    } as Env;
    expect(driveConfigFromEnv(partial)).toBeNull();
    expect(() => getMediaStorage(partial)).toThrow(
      StorageNotConfiguredError,
    );
  });

  it("builds Drive config without a folder id (drive.file scope)", () => {
    const { GOOGLE_DRIVE_FOLDER_ID: _ignored, ...noFolder } = driveEnv;
    expect(driveConfigFromEnv(noFolder as Env)).toEqual({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      refreshToken: config.refreshToken,
    });
  });

  it("builds Drive config from env and prefers Drive over R2", () => {
    expect(driveConfigFromEnv(driveEnv)).toEqual(config);
    expect(getMediaStorage(driveEnv).provider).toBe("drive");
    expect(
      getMediaStorage({ ...driveEnv, MEDIA: {} as R2Bucket } as Env).provider,
    ).toBe("drive");
  });

  it("trims whitespace and newlines from Drive secrets", () => {
    const padded = {
      ...base,
      GOOGLE_DRIVE_CLIENT_ID: `  ${config.clientId}\n`,
      GOOGLE_DRIVE_CLIENT_SECRET: `\n${config.clientSecret}  `,
      GOOGLE_DRIVE_REFRESH_TOKEN: ` ${config.refreshToken}\r\n`,
      GOOGLE_DRIVE_FOLDER_ID: `\t${config.folderId}\n`,
    } as Env;
    expect(driveConfigFromEnv(padded)).toEqual(config);
  });

  it("treats whitespace-only Drive secrets as unset", () => {
    const blank = {
      ...base,
      GOOGLE_DRIVE_CLIENT_ID: "  \n",
      GOOGLE_DRIVE_CLIENT_SECRET: config.clientSecret,
      GOOGLE_DRIVE_REFRESH_TOKEN: config.refreshToken,
    } as Env;
    expect(driveConfigFromEnv(blank)).toBeNull();
  });

  it("falls back to the R2 binding when Drive secrets are unset", () => {
    const env = { ...base, MEDIA: {} as R2Bucket } as Env;
    expect(getMediaStorage(env).provider).toBe("r2");
  });
});
