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
 * Read-only AVIF sensitive-metadata scan. AVIF metadata lives as items
 * declared in meta > iinf > infe: item_type "Exif" for EXIF, and
 * item_type "mime" with content_type "application/rdf+xml" for XMP
 * (older infe versions carry the content type without an item_type).
 * A top-level or meta-level "uuid" box with the standard XMP UUID, an
 * "xml " box, or a direct "Exif" box also counts. The file structure
 * is never rewritten: uploads with sensitive metadata are rejected so
 * the owner re-exports stripped or uses WebP, whose metadata we strip.
 * Returns the finding, or null when the AVIF is provably clean.
 * Structurally unparseable AVIF returns "malformed" (fail closed: a
 * file whose item declarations cannot be read cannot be proven clean).
 */
export type AvifMetadataFinding = "exif" | "xmp" | "malformed";

interface IsoBox {
  type: string;
  contentStart: number;
  end: number;
}

// Bounded box iterator: every declared size must fit inside the parent
// range, largesize (size 1) and to-end-of-parent (size 0) included.
function parseIsoBoxes(
  bytes: Uint8Array,
  start: number,
  end: number,
): IsoBox[] | null {
  const boxes: IsoBox[] = [];
  let offset = start;
  while (offset < end) {
    if (offset + 8 > end) return null;
    const size32 = u32be(bytes, offset);
    const type = brandAt(bytes, offset + 4);
    let headerSize = 8;
    let size: number;
    if (size32 === 1) {
      if (offset + 16 > end) return null;
      const large = new DataView(
        bytes.buffer,
        bytes.byteOffset + offset + 8,
        8,
      ).getBigUint64(0);
      if (large > BigInt(end - offset)) return null;
      size = Number(large);
      headerSize = 16;
    } else if (size32 === 0) {
      size = end - offset;
    } else {
      size = size32;
    }
    if (size < headerSize || offset + size > end) return null;
    boxes.push({ type, contentStart: offset + headerSize, end: offset + size });
    offset += size;
  }
  return boxes;
}

const XMP_UUID = [
  0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94,
  0x91, 0xe3, 0xaf, 0xac,
];

function nullTerminated(
  bytes: Uint8Array,
  start: number,
  end: number,
): { value: string; next: number } | null {
  let cursor = start;
  while (cursor < end && bytes[cursor] !== 0) cursor += 1;
  if (cursor >= end) return null;
  let value = "";
  for (let i = start; i < cursor; i += 1) {
    value += String.fromCharCode(bytes[i] ?? 0);
  }
  return { value, next: cursor + 1 };
}

// Classify one infe box. Returns a finding, null for a clean item, or
// "malformed" when the declaration cannot be read.
function classifyInfe(
  bytes: Uint8Array,
  box: IsoBox,
): AvifMetadataFinding | null {
  const start = box.contentStart;
  if (start + 4 > box.end) return "malformed";
  const version = bytes[start] ?? 0;
  if (version === 2 || version === 3) {
    // v2: item_ID u16, protection u16, item_type 4cc, item_name, then
    // for "mime" items content_type and optional content_encoding.
    // v3: item_ID u32, otherwise identical.
    const typeOffset = start + 4 + (version === 2 ? 4 : 6);
    if (typeOffset + 4 > box.end) return "malformed";
    const itemType = brandAt(bytes, typeOffset);
    if (itemType === "Exif") return "exif";
    if (itemType !== "mime") return null;
    const name = nullTerminated(bytes, typeOffset + 4, box.end);
    if (!name) return "malformed";
    const contentType = nullTerminated(bytes, name.next, box.end);
    if (!contentType) return "malformed";
    return contentType.value.toLowerCase().includes("rdf+xml")
      ? "xmp"
      : null;
  }
  if (version === 0 || version === 1) {
    // No item_type: item_ID u16, protection u16, item_name,
    // content_type, optional content_encoding.
    const name = nullTerminated(bytes, start + 8, box.end);
    if (!name) return "malformed";
    const contentType = nullTerminated(bytes, name.next, box.end);
    if (!contentType) return "malformed";
    const declared = `${name.value} ${contentType.value}`.toLowerCase();
    if (declared.includes("rdf+xml")) return "xmp";
    if (declared.includes("exif")) return "exif";
    return null;
  }
  return "malformed";
}

function scanMetaBox(
  bytes: Uint8Array,
  meta: IsoBox,
): AvifMetadataFinding | null {
  // meta is a FullBox: 4 bytes of version/flags before child boxes.
  if (meta.contentStart + 4 > meta.end) return "malformed";
  const children = parseIsoBoxes(bytes, meta.contentStart + 4, meta.end);
  if (!children) return "malformed";
  let sawIinf = false;
  for (const child of children) {
    if (child.type === "Exif") return "exif";
    if (child.type === "xml ") return "xmp";
    if (child.type === "uuid") {
      if (
        child.contentStart + 16 <= child.end &&
        XMP_UUID.every(
          (value, index) => bytes[child.contentStart + index] === value,
        )
      ) {
        return "xmp";
      }
      continue;
    }
    if (child.type !== "iinf") continue;
    sawIinf = true;
    // iinf is a FullBox, then entry_count (u16 in v0, u32 otherwise),
    // then one infe box per declared item.
    if (child.contentStart + 4 > child.end) return "malformed";
    const version = bytes[child.contentStart] ?? 0;
    const countSize = version === 0 ? 2 : 4;
    if (child.contentStart + 4 + countSize > child.end) return "malformed";
    const entries = parseIsoBoxes(
      bytes,
      child.contentStart + 4 + countSize,
      child.end,
    );
    if (!entries) return "malformed";
    for (const entry of entries) {
      if (entry.type !== "infe") continue;
      const finding = classifyInfe(bytes, entry);
      if (finding) return finding;
    }
  }
  // A meta box without item declarations cannot prove the file clean.
  return sawIinf ? null : "malformed";
}

export function avifSensitiveMetadata(
  bytes: Uint8Array,
): AvifMetadataFinding | null {
  const topLevel = parseIsoBoxes(bytes, 0, bytes.length);
  if (!topLevel || topLevel.length === 0 || topLevel[0]?.type !== "ftyp") {
    return "malformed";
  }
  let sawMeta = false;
  for (const box of topLevel) {
    if (box.type === "Exif") return "exif";
    if (box.type === "xml ") return "xmp";
    if (
      box.type === "uuid" &&
      box.contentStart + 16 <= box.end &&
      XMP_UUID.every(
        (value, index) => bytes[box.contentStart + index] === value,
      )
    ) {
      return "xmp";
    }
    if (box.type === "meta") {
      sawMeta = true;
      const finding = scanMetaBox(bytes, box);
      if (finding) return finding;
    }
    if (box.type === "moov") {
      // Image sequences (avis) keep metadata in moov > udta > meta.
      const moovChildren = parseIsoBoxes(bytes, box.contentStart, box.end);
      if (!moovChildren) return "malformed";
      for (const child of moovChildren) {
        const containers =
          child.type === "udta"
            ? parseIsoBoxes(bytes, child.contentStart, child.end)
            : child.type === "meta"
              ? [child]
              : [];
        if (!containers) return "malformed";
        for (const inner of containers) {
          if (inner.type !== "meta") continue;
          sawMeta = true;
          const finding = scanMetaBox(bytes, inner);
          if (finding) return finding;
        }
      }
    }
  }
  // Still-image AVIF without a meta box is not a valid AVIF; sequences
  // without any metadata declaration have nothing to reject.
  if (!sawMeta) {
    const majorBrand = brandAt(bytes, 8);
    return majorBrand === "avis" ? null : "malformed";
  }
  return null;
}

/**
 * Lossless container-level metadata stripping (no re-encode, no quality
 * loss, format preserved): JPEG APP1 (EXIF/XMP), APP13 (Photoshop IRB)
 * and COM segments; PNG eXIf/tEXt/iTXt/zTXt/tIME chunks; WebP EXIF and
 * XMP chunks (RIFF size and VP8X flags fixed). AVIF is returned
 * byte-identical: rewriting ISO-BMFF boxes safely needs a real parser,
 * so AVIF uploads carrying EXIF/XMP are rejected by
 * avifSensitiveMetadata before this runs. Malformed containers are
 * returned unchanged; signature and dimension validation already ran
 * before this is called.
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
