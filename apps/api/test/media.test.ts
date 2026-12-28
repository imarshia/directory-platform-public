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

import { avifSensitiveMetadata } from "../src/media";

describe("AVIF sensitive metadata scan", () => {
  const u32 = (value: number) => [
    (value >> 24) & 255,
    (value >> 16) & 255,
    (value >> 8) & 255,
    value & 255,
  ];
  const box = (type: string, ...payload: number[][]) => {
    const body = payload.flat();
    return [...u32(8 + body.length), ...ascii(type), ...body];
  };
  const fullBox = (type: string, version: number, ...payload: number[][]) =>
    box(type, [version, 0, 0, 0], ...payload);
  const ftyp = box("ftyp", ascii("avif"), u32(0), ascii("avif"), ascii("mif1"));
  // infe v2: item_ID, protection index, item_type, item_name, then
  // content_type for mime items.
  const infeV2 = (itemType: string, contentType?: string) =>
    fullBox(
      "infe",
      2,
      [0, 1, 0, 0],
      ascii(itemType),
      [0],
      contentType ? [...ascii(contentType), 0] : [],
    );
  const metaWithItems = (...items: number[][]) =>
    fullBox(
      "meta",
      0,
      fullBox("hdlr", 0, u32(0), ascii("pict"), u32(0), u32(0), u32(0), [0]),
      fullBox("iinf", 0, [0, items.length], ...items),
    );
  const mdat = box("mdat", [1, 2, 3, 4]);

  it("accepts a clean AVIF and leaves it byte-identical", () => {
    const clean = new Uint8Array([
      ...ftyp,
      ...metaWithItems(infeV2("av01")),
      ...mdat,
    ]);
    expect(avifSensitiveMetadata(clean)).toBeNull();
    expect(stripImageMetadata(clean, "image/avif")).toEqual(clean);
  });

  it("rejects AVIF with an Exif item", () => {
    const withExif = new Uint8Array([
      ...ftyp,
      ...metaWithItems(infeV2("av01"), infeV2("Exif")),
      ...mdat,
    ]);
    expect(avifSensitiveMetadata(withExif)).toBe("exif");
  });

  it("rejects AVIF with an XMP mime item", () => {
    const withXmp = new Uint8Array([
      ...ftyp,
      ...metaWithItems(infeV2("av01"), infeV2("mime", "application/rdf+xml")),
      ...mdat,
    ]);
    expect(avifSensitiveMetadata(withXmp)).toBe("xmp");
  });

  it("rejects legacy infe v0 XMP declarations", () => {
    const legacy = fullBox(
      "infe",
      0,
      [0, 2, 0, 0],
      [...ascii("xmp"), 0],
      [...ascii("application/rdf+xml"), 0],
    );
    const file = new Uint8Array([
      ...ftyp,
      ...metaWithItems(infeV2("av01"), legacy),
      ...mdat,
    ]);
    expect(avifSensitiveMetadata(file)).toBe("xmp");
  });

  it("rejects the standard XMP uuid box", () => {
    const uuid = box("uuid", [
      0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99,
      0x94, 0x91, 0xe3, 0xaf, 0xac,
    ]);
    const file = new Uint8Array([
      ...ftyp,
      ...metaWithItems(infeV2("av01")),
      ...uuid,
      ...mdat,
    ]);
    expect(avifSensitiveMetadata(file)).toBe("xmp");
  });

  it("fails closed on malformed AVIF without crashing", () => {
    // Truncated meta box.
    expect(
      avifSensitiveMetadata(new Uint8Array([...ftyp, 0, 0, 1, 0, ...ascii("meta"), 0, 0])),
    ).toBe("malformed");
    // Meta without iinf item declarations.
    expect(
      avifSensitiveMetadata(
        new Uint8Array([...ftyp, ...fullBox("meta", 0), ...mdat]),
      ),
    ).toBe("malformed");
    // Still-image AVIF with no meta box at all.
    expect(avifSensitiveMetadata(new Uint8Array([...ftyp, ...mdat]))).toBe(
      "malformed",
    );
    // Garbage and empty input.
    expect(avifSensitiveMetadata(new Uint8Array([1, 2, 3]))).toBe("malformed");
    expect(avifSensitiveMetadata(new Uint8Array([]))).toBe("malformed");
  });
});
