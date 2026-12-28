import { describe, expect, it } from "vitest";
import { detectImageType } from "../src/media";

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

function ascii(text: string): number[] {
  return [...text].map((char) => char.charCodeAt(0));
}

describe("image signature detection", () => {
  it("detects JPEG", () => {
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10))).toEqual({
      mimeType: "image/jpeg",
      extension: "jpg",
    });
  });

  it("detects PNG", () => {
    expect(
      detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
    ).toEqual({ mimeType: "image/png", extension: "png" });
  });

  it("detects WebP", () => {
    expect(
      detectImageType(
        bytes(...ascii("RIFF"), 0x24, 0x00, 0x00, 0x00, ...ascii("WEBP")),
      ),
    ).toEqual({ mimeType: "image/webp", extension: "webp" });
  });

  it("detects AVIF major brands", () => {
    for (const brand of ["avif", "avis"]) {
      expect(
        detectImageType(
          bytes(
            0x00,
            0x00,
            0x00,
            0x10,
            ...ascii("ftyp"),
            ...ascii(brand),
            0x00,
            0x00,
            0x00,
            0x00,
          ),
        ),
      ).toEqual({ mimeType: "image/avif", extension: "avif" });
    }
  });

  it("detects AVIF declared through compatible brands", () => {
    // Generic HEIF major brand with an AVIF compatible brand.
    expect(
      detectImageType(
        bytes(
          0x00,
          0x00,
          0x00,
          0x18,
          ...ascii("ftyp"),
          ...ascii("mif1"),
          0x00,
          0x00,
          0x00,
          0x00,
          ...ascii("mif1"),
          ...ascii("avif"),
        ),
      ),
    ).toEqual({ mimeType: "image/avif", extension: "avif" });
  });

  it("rejects generic HEIF without an AVIF brand", () => {
    for (const brand of ["mif1", "mif2", "msf1", "heic", "heix"]) {
      expect(
        detectImageType(
          bytes(
            0x00,
            0x00,
            0x00,
            0x18,
            ...ascii("ftyp"),
            ...ascii(brand),
            0x00,
            0x00,
            0x00,
            0x00,
            ...ascii(brand),
            ...ascii("miaf"),
          ),
        ),
      ).toBeNull();
    }
  });

  it("rejects truncated or malformed ftyp headers", () => {
    // Declared box longer than the header provided, generic major brand:
    // compatible brands cannot be confirmed.
    expect(
      detectImageType(
        bytes(
          0x00,
          0x00,
          0x00,
          0x20,
          ...ascii("ftyp"),
          ...ascii("mif1"),
          0x00,
          0x00,
          0x00,
          0x00,
        ),
      ),
    ).toBeNull();
    // Box size too small to hold major brand and minor version.
    expect(
      detectImageType(
        bytes(0x00, 0x00, 0x00, 0x08, ...ascii("ftyp"), ...ascii("avif")),
      ),
    ).toBeNull();
    // Box size not a whole number of brands.
    expect(
      detectImageType(
        bytes(
          0x00,
          0x00,
          0x00,
          0x12,
          ...ascii("ftyp"),
          ...ascii("avif"),
          0x00,
          0x00,
          0x00,
          0x00,
          0x00,
          0x00,
        ),
      ),
    ).toBeNull();
    // Header cut off before the minor version.
    expect(
      detectImageType(
        bytes(0x00, 0x00, 0x00, 0x10, ...ascii("ftyp"), ...ascii("avif")),
      ),
    ).toBeNull();
  });

  it("rejects other formats and disguised files", () => {
    // GIF
    expect(detectImageType(bytes(...ascii("GIF89a")))).toBeNull();
    // SVG / HTML text claiming to be an image
    expect(detectImageType(bytes(...ascii("<svg xmlns=")))).toBeNull();
    expect(detectImageType(bytes(...ascii("<!DOCTYPE html>")))).toBeNull();
    // RIFF container that is not WebP (for example WAV)
    expect(
      detectImageType(
        bytes(...ascii("RIFF"), 0x24, 0x00, 0x00, 0x00, ...ascii("WAVE")),
      ),
    ).toBeNull();
    // ISO-BMFF video brand, not AVIF
    expect(
      detectImageType(
        bytes(0x00, 0x00, 0x00, 0x20, ...ascii("ftyp"), ...ascii("isom")),
      ),
    ).toBeNull();
    // Truncated headers
    expect(detectImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(detectImageType(bytes())).toBeNull();
  });
});

import { stripImageMetadata } from "../src/media";

describe("image metadata stripping", () => {
  it("removes JPEG EXIF APP1 and keeps scan data", () => {
    const exif = new TextEncoder().encode("Exif\0\0GPSDATA");
    const app1 = new Uint8Array([0xff, 0xe1, 0, exif.length + 2, ...exif]);
    const sos = new Uint8Array([0xff, 0xda, 0, 2, 1, 2, 3]);
    const jpeg = new Uint8Array([0xff, 0xd8, ...app1, ...sos]);
    const out = stripImageMetadata(jpeg, "image/jpeg");
    expect(new TextDecoder().decode(out)).not.toContain("GPSDATA");
    expect(out.slice(-3)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("removes PNG tEXt/eXIf chunks and keeps IHDR/IEND", () => {
    const chunk = (type: string, data: number[]) => {
      const len = data.length;
      return [
        (len >> 24) & 255, (len >> 16) & 255, (len >> 8) & 255, len & 255,
        ...new TextEncoder().encode(type), ...data, 0, 0, 0, 0,
      ];
    };
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...chunk("IHDR", new Array(13).fill(0)),
      ...chunk("tEXt", [...new TextEncoder().encode("GPS\0secret")]),
      ...chunk("IEND", []),
    ]);
    const out = stripImageMetadata(png, "image/png");
    expect(new TextDecoder().decode(out)).not.toContain("secret");
    expect(new TextDecoder().decode(out)).toContain("IHDR");
  });

  it("removes WebP EXIF chunk and fixes RIFF size", () => {
    const chunk = (type: string, data: number[]) => [
      ...new TextEncoder().encode(type),
      data.length & 255, 0, 0, 0, ...data,
      ...(data.length % 2 ? [0] : []),
    ];
    const body = [
      ...chunk("VP8 ", [1, 2, 3, 4]),
      ...chunk("EXIF", [...new TextEncoder().encode("GPSDATA!")]),
    ];
    const riffSize = 4 + body.length;
    const webp = new Uint8Array([
      ...new TextEncoder().encode("RIFF"),
      riffSize & 255, (riffSize >> 8) & 255, 0, 0,
      ...new TextEncoder().encode("WEBP"),
      ...body,
    ]);
    const out = stripImageMetadata(webp, "image/webp");
    expect(new TextDecoder().decode(out)).not.toContain("GPSDATA");
    const declared =
      (out[4] ?? 0) | ((out[5] ?? 0) << 8) | ((out[6] ?? 0) << 16);
    expect(declared).toBe(out.length - 8);
  });
});
