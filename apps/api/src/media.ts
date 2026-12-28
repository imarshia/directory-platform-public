// Image type detection from actual file signatures. The browser-provided
// MIME type and the original filename are never trusted for storage keys
// or content types; only these four formats are accepted.

export interface DetectedImageType {
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/avif";
  extension: "jpg" | "png" | "webp" | "avif";
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

// AVIF files are ISO-BMFF: a 4-byte box size, "ftyp", a major brand, a
// minor version, then zero or more compatible brands. Only the AVIF
// brands themselves prove AVIF: "avif" (still image) and "avis" (image
// sequence). Generic HEIF brands such as "mif1"/"mif2"/"msf1" also cover
// HEIC and other HEIF files, so they count only when an AVIF brand also
// appears in the compatible-brands list, which is how AVIF encoders that
// use a generic major brand declare AVIF compatibility.
const AVIF_BRANDS = new Set(["avif", "avis"]);

function brandAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function isAvifHeader(bytes: Uint8Array): boolean {
  if (!asciiAt(bytes, 4, "ftyp") || bytes.length < 16) return false;
  const boxSize =
    ((bytes[0] ?? 0) << 24) |
    ((bytes[1] ?? 0) << 16) |
    ((bytes[2] ?? 0) << 8) |
    (bytes[3] ?? 0);
  // A well-formed ftyp box holds size + type + major brand + minor
  // version (16 bytes) plus whole 4-byte compatible brands.
  if (boxSize < 16 || (boxSize - 16) % 4 !== 0) return false;
  const majorBrand = brandAt(bytes, 8);
  if (AVIF_BRANDS.has(majorBrand)) return true;
  // Generic major brand: require an AVIF compatible brand inside the
  // declared box. If the header we were given ends before the box does,
  // compatibility cannot be confirmed, so reject rather than guess.
  if (bytes.length < boxSize) return false;
  for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
    if (AVIF_BRANDS.has(brandAt(bytes, offset))) return true;
  }
  return false;
}

export function detectImageType(bytes: Uint8Array): DetectedImageType | null {
  // JPEG: FF D8 FF
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mimeType: "image/png", extension: "png" };
  }
  // WebP: "RIFF" + 4-byte size + "WEBP"
  if (asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) {
    return { mimeType: "image/webp", extension: "webp" };
  }
  if (isAvifHeader(bytes)) {
    return { mimeType: "image/avif", extension: "avif" };
  }
  return null;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

export const MAX_IMAGE_DIMENSION = 12000;
export const MAX_IMAGE_PIXELS = 40_000_000;

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

function u16be(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function u24le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16)
  );
}

/**
 * Read pixel dimensions from the container header without decoding.
 * Returns null when dimensions cannot be proven from the header bytes
 * provided; callers reject oversized or unprovable images to blunt
 * decompression-bomb uploads. AVIF dimensions live in the ispe box,
 * which may sit beyond a small header slice, so the caller passes the
 * first 64 KiB.
 */
export function imageDimensions(
  bytes: Uint8Array,
  mimeType: DetectedImageType["mimeType"],
): ImageDimensions | null {
  if (mimeType === "image/png") {
    // IHDR is the first chunk: width and height at bytes 16..24.
    if (bytes.length < 24 || !asciiAt(bytes, 12, "IHDR")) return null;
    return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  if (mimeType === "image/jpeg") {
    // Walk markers until a Start Of Frame segment carries dimensions.
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return null;
      const marker = bytes[offset + 1] ?? 0;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = u16be(bytes, offset + 2);
      if (length < 2) return null;
      const isSof =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        return {
          height: u16be(bytes, offset + 5),
          width: u16be(bytes, offset + 7),
        };
      }
      offset += 2 + length;
    }
    return null;
  }
  if (mimeType === "image/webp") {
    if (asciiAt(bytes, 12, "VP8X") && bytes.length >= 30) {
      return {
        width: u24le(bytes, 24) + 1,
        height: u24le(bytes, 27) + 1,
      };
    }
    if (asciiAt(bytes, 12, "VP8L") && bytes.length >= 25) {
      const bits =
        (bytes[21] ?? 0) |
        ((bytes[22] ?? 0) << 8) |
        ((bytes[23] ?? 0) << 16) |
        ((bytes[24] ?? 0) << 24);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    if (asciiAt(bytes, 12, "VP8 ") && bytes.length >= 30) {
      return {
        width: ((bytes[26] ?? 0) | ((bytes[27] ?? 0) << 8)) & 0x3fff,
        height: ((bytes[28] ?? 0) | ((bytes[29] ?? 0) << 8)) & 0x3fff,
      };
    }
    return null;
  }
  // AVIF: scan for the ispe box (version/flags, then width, height).
  for (let offset = 0; offset + 20 <= bytes.length; offset += 1) {
    if (asciiAt(bytes, offset + 4, "ispe")) {
      return {
        width: u32be(bytes, offset + 12),
        height: u32be(bytes, offset + 16),
      };
    }
  }
  return null;
}

export function dimensionsWithinLimits(dimensions: ImageDimensions | null): boolean {
  if (!dimensions) return false;
  const { width, height } = dimensions;
  return (
    width > 0 &&
    height > 0 &&
    width <= MAX_IMAGE_DIMENSION &&
    height <= MAX_IMAGE_DIMENSION &&
    width * height <= MAX_IMAGE_PIXELS
  );
}

/**
 * Lossless container-level metadata stripping (no re-encode, no quality
 * loss, format preserved): JPEG APP1 (EXIF/XMP), APP13 (Photoshop IRB)
 * and COM segments; PNG eXIf/tEXt/iTXt/zTXt/tIME chunks; WebP EXIF and
 * XMP chunks (RIFF size and VP8X flags fixed). AVIF metadata boxes are
 * left untouched: rewriting ISO-BMFF boxes safely needs a real parser,
 * so AVIF uploads should be exported without metadata by the owner.
 * Malformed containers are returned unchanged; signature and dimension
 * validation already ran before this is called.
 */
export function stripImageMetadata(
  bytes: Uint8Array,
  mimeType: DetectedImageType["mimeType"],
): Uint8Array {
  if (mimeType === "image/jpeg") return stripJpeg(bytes);
  if (mimeType === "image/png") return stripPng(bytes);
  if (mimeType === "image/webp") return stripWebp(bytes);
  return bytes;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const parts: Uint8Array[] = [bytes.slice(0, 2)];
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return bytes;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda) break; // SOS: scan data follows, keep the rest
    const length = u16be(bytes, offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) return bytes;
    const isMetadata = marker === 0xe1 || marker === 0xed || marker === 0xfe;
    if (!isMetadata) parts.push(bytes.slice(offset, offset + 2 + length));
    offset += 2 + length;
  }
  parts.push(bytes.slice(offset));
  return concat(parts);
}

const PNG_METADATA_CHUNKS = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);

function stripPng(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8) return bytes;
  const parts: Uint8Array[] = [bytes.slice(0, 8)];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = u32be(bytes, offset);
    const type = brandAt(bytes, offset + 4);
    const total = 12 + length;
    if (offset + total > bytes.length) return bytes;
    if (!PNG_METADATA_CHUNKS.has(type)) {
      parts.push(bytes.slice(offset, offset + total));
    }
    offset += total;
    if (type === "IEND") break;
  }
  if (offset < bytes.length) parts.push(bytes.slice(offset));
  return concat(parts);
}

function stripWebp(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12) return bytes;
  const parts: Uint8Array[] = [];
  let offset = 12;
  let removed = false;
  while (offset + 8 <= bytes.length) {
    const type = brandAt(bytes, offset);
    const length =
      (bytes[offset + 4] ?? 0) |
      ((bytes[offset + 5] ?? 0) << 8) |
      ((bytes[offset + 6] ?? 0) << 16) |
      ((bytes[offset + 7] ?? 0) << 24);
    const total = 8 + length + (length % 2);
    if (length < 0 || offset + total > bytes.length) return bytes;
    if (type === "EXIF" || type === "XMP ") {
      removed = true;
    } else {
      const chunk = bytes.slice(offset, offset + total);
      if (type === "VP8X" && chunk.length > 8) {
        // Clear EXIF (0x08) and XMP (0x04) feature flags.
        chunk[8] = (chunk[8] ?? 0) & ~0x0c;
      }
      parts.push(chunk);
    }
    offset += total;
  }
  if (!removed) return bytes;
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.slice(0, 12));
  out.set(body, 12);
  const riffSize = out.length - 8;
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >> 8) & 0xff;
  out[6] = (riffSize >> 16) & 0xff;
  out[7] = (riffSize >> 24) & 0xff;
  return out;
}
