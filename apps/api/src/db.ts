import type {
  Article,
  Category,
  City,
  Listing,
  Media,
  Redirect,
  Review,
  ArticleComment,
  ToolQa,
  ToolProfile,
  ToolSource,
  ToolAlternative,
  ArticleTool,
  SearchSynonym,
} from "@directory/shared";

type Row = Record<string, unknown>;

function str(row: Row, key: string): string {
  return String(row[key] ?? "");
}
function strOrNull(row: Row, key: string): string | null {
  const value = row[key];
  return value === null || value === undefined ? null : String(value);
}
function num(row: Row, key: string): number {
  return Number(row[key] ?? 0);
}

export function mapCategory(row: Row): Category {
  return {
    id: str(row, "id"),
    parentId: strOrNull(row, "parent_id"),
    listingType: strOrNull(row, "listing_type") as Category["listingType"],
    name: str(row, "name"),
    slug: str(row, "slug"),
    description: strOrNull(row, "description"),
    sortOrder: num(row, "sort_order"),
    status: str(row, "status") as Category["status"],
    metaTitle: strOrNull(row, "meta_title"),
    metaDescription: strOrNull(row, "meta_description"),
    canonicalUrl: strOrNull(row, "canonical_url"),
    noindex: num(row, "noindex") === 1,
  };
}

export function mapCity(row: Row): City {
  return {
    id: str(row, "id"),
    province: str(row, "province"),
    name: str(row, "name"),
    slug: str(row, "slug"),
    description: strOrNull(row, "description"),
    status: str(row, "status") as City["status"],
    metaTitle: strOrNull(row, "meta_title"),
    metaDescription: strOrNull(row, "meta_description"),
    canonicalUrl: strOrNull(row, "canonical_url"),
    noindex: num(row, "noindex") === 1,
  };
}

export function mapMedia(row: Row): Media {
  return {
    id: str(row, "id"),
    storageKey: str(row, "storage_key") || str(row, "r2_key"),
    filename: str(row, "filename"),
    mimeType: str(row, "mime_type"),
    sizeBytes: num(row, "size_bytes"),
    altText: strOrNull(row, "alt_text"),
    createdAt: str(row, "created_at"),
  };
}

export function mapListing(row: Row): Listing {
  const attributes: Record<string, string | number | boolean | null> = {};
  try {
    const parsed: unknown = JSON.parse(str(row, "attributes_json") || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      // Drop anything outside the bounded scalar attribute shape, even if
      // an older row contains nested or oversized values.
      for (const [key, value] of Object.entries(parsed).slice(0, 50)) {
        if (key.length > 80) continue;
        if (
          value === null ||
          typeof value === "number" ||
          typeof value === "boolean" ||
          (typeof value === "string" &&
            value.length <= (key === "longDescription" ? 30000 : 500))
        ) {
          attributes[key] = value;
        }
      }
    }
  } catch {
    // Malformed stored JSON maps to empty attributes.
  }
  const base = {
    id: str(row, "id"),
    name: str(row, "name"),
    slug: str(row, "slug"),
    summary: str(row, "summary"),
    description: strOrNull(row, "description"),
    categoryId: strOrNull(row, "category_id"),
    cityId: strOrNull(row, "city_id"),
    status: str(row, "status") as Listing["status"],
    coverMediaId: strOrNull(row, "cover_media_id"),
    websiteUrl: strOrNull(row, "website_url"),
    phone: strOrNull(row, "phone"),
    address: strOrNull(row, "address"),
    attributes,
    metaTitle: strOrNull(row, "meta_title"),
    metaDescription: strOrNull(row, "meta_description"),
    canonicalUrl: strOrNull(row, "canonical_url"),
    noindex: num(row, "noindex") === 1,
    sourceType: str(row, "source_type") as Listing["sourceType"],
    sourceUrl: strOrNull(row, "source_url"),
    verificationStatus: str(
      row,
      "verification_status",
    ) as Listing["verificationStatus"],
    lastCheckedAt: strOrNull(row, "last_checked_at"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    publishedAt: strOrNull(row, "published_at"),
    faqs: [],
  };
  const type = str(row, "type");
  if (type === "tool") return { ...base, type: "tool", cityId: null };
  if (type === "place") return { ...base, type: "place" };
  return { ...base, type: "business" };
}

export function mapArticle(row: Row): Article {
  return {
    id: str(row, "id"),
    title: str(row, "title"),
    slug: str(row, "slug"),
    excerpt: str(row, "excerpt"),
    body: str(row, "body"),
    bodyFormat: str(row, "body_format") === "html" ? "html" : "markdown",
    coverMediaId: strOrNull(row, "cover_media_id"),
    categoryId: strOrNull(row, "category_id"),
    categoryIds: strOrNull(row, "category_id")
      ? [strOrNull(row, "category_id") as string]
      : [],
    author: str(row, "author"),
    status: str(row, "status") as Article["status"],
    metaTitle: strOrNull(row, "meta_title"),
    metaDescription: strOrNull(row, "meta_description"),
    canonicalUrl: strOrNull(row, "canonical_url"),
    noindex: num(row, "noindex") === 1,
    sourceType: str(row, "source_type") as Article["sourceType"],
    sourceUrl: strOrNull(row, "source_url"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    publishedAt: strOrNull(row, "published_at"),
    faqs: [],
  };
}

export interface Cursor {
  updatedAt: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function decodeCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const json = atob(raw.replaceAll("-", "+").replaceAll("_", "/"));
    const parsed = JSON.parse(json) as Partial<Cursor>;
    if (typeof parsed.updatedAt === "string" && typeof parsed.id === "string") {
      return { updatedAt: parsed.updatedAt, id: parsed.id };
    }
  } catch {
    return null;
  }
  return null;
}

export function mapRedirect(row: Row): Redirect {
  return {
    id: str(row, "id"),
    fromPath: str(row, "from_path"),
    toPath: str(row, "to_path"),
    statusCode: num(row, "status_code") as Redirect["statusCode"],
    createdAt: str(row, "created_at"),
  };
}

export function mapSearchSynonym(row: Row): SearchSynonym {
  let synonyms: string[] = [];
  try {
    const parsed = JSON.parse(str(row, "synonyms_json") || "[]");
    if (Array.isArray(parsed))
      synonyms = parsed.filter((x) => typeof x === "string").slice(0, 20);
  } catch { /* corrupted row exports as empty group */ }
  return {
    id: str(row, "id"),
    term: str(row, "term"),
    synonyms,
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

export function mapReview(row: Row): Review {
  return {
    id: str(row, "id"),
    listingId: str(row, "listing_id"),
    authorName: str(row, "author_name"),
    rating: num(row, "rating"),
    body: str(row, "body"),
    status: str(row, "status") as Review["status"],
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

export function mapArticleComment(row: Row): ArticleComment {
  return {
    id: str(row, "id"),
    articleId: str(row, "article_id"),
    displayName: str(row, "display_name"),
    authorImage: strOrNull(row, "author_image"),
    rating: num(row, "rating"),
    body: str(row, "body"),
    status: str(row, "status") as ArticleComment["status"],
    adminReply: strOrNull(row, "admin_reply"),
    replyAt: strOrNull(row, "reply_at"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

export function mapToolQa(row: Row): ToolQa {
  return {
    id: str(row, "id"),
    listingId: str(row, "listing_id"),
    pageType: str(row, "page_type") as ToolQa["pageType"],
    parentId: strOrNull(row, "parent_id"),
    displayName: str(row, "display_name"),
    authorImage: strOrNull(row, "author_image"),
    body: str(row, "body"),
    status: str(row, "status") as ToolQa["status"],
    adminReply: strOrNull(row, "admin_reply"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

const boolOrNull = (r: Row, k: string) =>
  r[k] === null || r[k] === undefined ? null : num(r, k) === 1;
const jsonArr = (r: Row, k: string) => {
  try {
    const v = JSON.parse(str(r, k) || "[]");
    return Array.isArray(v)
      ? v.filter((x) => typeof x === "string").slice(0, 30)
      : [];
  } catch {
    return [];
  }
};
export function mapToolProfile(r: Row): ToolProfile {
  return {
    listingId: str(r, "listing_id"),
    documentationUrl: strOrNull(r, "documentation_url"),
    pricingModel: str(r, "pricing_model") as ToolProfile["pricingModel"],
    pricingUrl: strOrNull(r, "pricing_url"),
    pricingNotes: strOrNull(r, "pricing_notes"),
    pricingVerifiedAt: strOrNull(r, "pricing_verified_at"),
    isOpenSource: boolOrNull(r, "is_open_source"),
    license: strOrNull(r, "license"),
    repositoryUrl: strOrNull(r, "repository_url"),
    selfHosting: boolOrNull(r, "self_hosting"),
    deploymentModel: strOrNull(r, "deployment_model"),
    platforms: jsonArr(r, "platforms_json"),
    languages: jsonArr(r, "languages_json"),
    apiAvailable: boolOrNull(r, "api_available"),
    originCountry: strOrNull(r, "origin_country"),
    iranAvailability: str(
      r,
      "iran_availability",
    ) as ToolProfile["iranAvailability"],
    persianSupport: boolOrNull(r, "persian_support"),
    paymentAccessibility: strOrNull(r, "payment_accessibility"),
    registrationLimitations: strOrNull(r, "registration_limitations"),
    regionalRestrictions: strOrNull(r, "regional_restrictions"),
    iranNotes: strOrNull(r, "iran_notes"),
    iranVerifiedAt: strOrNull(r, "iran_verified_at"),
    verificationStatus: str(
      r,
      "verification_status",
    ) as ToolProfile["verificationStatus"],
    lastVerifiedAt: strOrNull(r, "last_verified_at"),
    verificationNotes: strOrNull(r, "verification_notes"),
    createdAt: str(r, "created_at"),
    updatedAt: str(r, "updated_at"),
  };
}
export function mapToolSource(r: Row): ToolSource {
  return {
    id: str(r, "id"),
    listingId: str(r, "listing_id"),
    url: str(r, "url"),
    title: str(r, "title"),
    sourceType: str(r, "source_type") as ToolSource["sourceType"],
    checkedAt: strOrNull(r, "checked_at"),
    notes: strOrNull(r, "notes"),
    fields: jsonArr(r, "fields_json"),
    status: str(r, "status") as ToolSource["status"],
    createdAt: str(r, "created_at"),
    updatedAt: str(r, "updated_at"),
  };
}
export function mapToolAlternative(r: Row): ToolAlternative {
  return {
    toolId: str(r, "tool_id"),
    alternativeToolId: str(r, "alternative_tool_id"),
    reason: strOrNull(r, "reason"),
    useCase: strOrNull(r, "use_case"),
    differences: strOrNull(r, "differences"),
    sortOrder: num(r, "sort_order"),
    status: str(r, "status") as ToolAlternative["status"],
    createdAt: str(r, "created_at"),
    updatedAt: str(r, "updated_at"),
  };
}
export function mapArticleTool(r: Row): ArticleTool {
  return {
    articleId: str(r, "article_id"),
    toolId: str(r, "tool_id"),
    relation: str(r, "relation") as ArticleTool["relation"],
    sortOrder: num(r, "sort_order"),
    note: strOrNull(r, "note"),
  };
}
