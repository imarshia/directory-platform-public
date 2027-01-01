import { z } from "zod";

export { renderMarkdown } from "./markdown";
export { sanitizeArticleHtml } from "./html";
export const articleBodyFormatSchema = z.enum(["markdown", "html"]);
export type ArticleBodyFormat = z.infer<typeof articleBodyFormatSchema>;

/** Listing kinds supported by the directory. Admin-managed only; no public profiles. */
export const listingTypeSchema = z.enum(["business", "place", "tool"]);
export type ListingType = z.infer<typeof listingTypeSchema>;

export const publishStatusSchema = z.enum(["draft", "published", "archived"]);
export type PublishStatus = z.infer<typeof publishStatusSchema>;

export const verificationStatusSchema = z.enum([
  "unverified",
  "checked",
  "needs_recheck",
]);
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

export const sourceTypeSchema = z.enum([
  "personal_experience",
  "research",
  "official_source",
  "community_suggestion",
]);
export type SourceType = z.infer<typeof sourceTypeSchema>;

/** Lowercase Latin slug. Persian titles keep a hand-written Latin slug for clean URLs. */
export const slugSchema = z
  .string()
  .min(2)
  .max(120)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "slug must be lowercase Latin words joined by hyphens",
  );

/** First free slug: base, then base-2, base-3, ... (max 120 chars). */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  const numeric = base.match(/^(.*)-(\d+)$/);
  const stem = numeric?.[1] ?? base;
  for (let n = numeric ? Number(numeric[2]) + 1 : 2; ; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${stem.slice(0, 120 - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

// Only https URLs may be stored for fields rendered as links or canonicals.
// This rejects javascript:, data:, http:, and credential-bearing URLs.
export const httpsUrlSchema = z
  .url()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        url.hostname.includes(".") &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "URL must be a valid https URL without credentials");
const optionalUrl = httpsUrlSchema.optional().nullable();
const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable();

export const categorySchema = z.object({
  id: z.string().min(1),
  parentId: z.string().min(1).optional().nullable(),
  listingType: listingTypeSchema.optional().nullable(),
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  description: optionalText(1000),
  sortOrder: z.number().int().min(0).default(0),
  status: publishStatusSchema.default("draft"),
  metaTitle: optionalText(160),
  metaDescription: optionalText(320),
  // Per-page SEO controls: canonical override (absolute URL) and noindex.
  canonicalUrl: optionalUrl,
  noindex: z.boolean().default(false),
});
export type Category = z.infer<typeof categorySchema>;

export const citySchema = z.object({
  id: z.string().min(1),
  province: z.string().trim().min(2).max(120),
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  description: optionalText(1000),
  status: publishStatusSchema.default("draft"),
  metaTitle: optionalText(160),
  metaDescription: optionalText(320),
  // Per-page SEO controls: canonical override (absolute URL) and noindex.
  canonicalUrl: optionalUrl,
  noindex: z.boolean().default(false),
});
export type City = z.infer<typeof citySchema>;

// storageKey is provider-neutral (Google Drive primary, R2 fallback).
// Snapshots exported before the rename used r2Key; accept both on read.
export const mediaSchema = z.preprocess(
  (value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      if (!record.storageKey && typeof record.r2Key === "string") {
        return { ...record, storageKey: record.r2Key };
      }
    }
    return value;
  },
  z.object({
    id: z.string().min(1),
    storageKey: z.string().min(1),
    filename: z.string().min(1).max(255),
    mimeType: z.string().min(1).max(120),
    sizeBytes: z.number().int().min(0),
    altText: optionalText(300),
    createdAt: z.string().min(1),
  }),
);
export type Media = z.infer<typeof mediaSchema>;

const listingBase = {
  id: z.string().min(1),
  name: z.string().trim().min(2).max(200),
  slug: slugSchema,
  summary: z.string().trim().min(10).max(320),
  description: optionalText(20000),
  categoryId: z.string().min(1).optional().nullable(),
  cityId: z.string().min(1).optional().nullable(),
  status: publishStatusSchema.default("draft"),
  coverMediaId: z.string().min(1).optional().nullable(),
  websiteUrl: optionalUrl,
  phone: optionalText(40),
  address: optionalText(500),
  attributes: z
    .record(
      z.string().trim().min(1).max(80),
      z.union([z.string().max(30000), z.number(), z.boolean(), z.null()]),
    )
    .refine((value) => Object.keys(value).length <= 50, {
      message: "attributes may contain at most 50 entries",
    })
    // Only the long-form tool description may exceed the scalar bound;
    // every other attribute stays a short card/stat value.
    .refine(
      (value) =>
        Object.entries(value).every(
          ([key, entry]) =>
            typeof entry !== "string" ||
            entry.length <= (key === "longDescription" ? 30000 : 500),
        ),
      { message: "attribute values are too long" },
    )
    .default({}),
  metaTitle: optionalText(160),
  metaDescription: optionalText(320),
  // Per-page SEO controls: canonical override (absolute URL) and noindex.
  canonicalUrl: optionalUrl,
  noindex: z.boolean().default(false),
  sourceType: sourceTypeSchema.default("research"),
  sourceUrl: optionalUrl,
  verificationStatus: verificationStatusSchema.default("unverified"),
  lastCheckedAt: z.string().optional().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  publishedAt: z.string().optional().nullable(),
};

export const businessListingSchema = z.object({
  ...listingBase,
  type: z.literal("business"),
});
export const placeListingSchema = z.object({
  ...listingBase,
  type: z.literal("place"),
});
export const toolListingSchema = z.object({
  ...listingBase,
  type: z.literal("tool"),
  // Tools are not tied to a city; keep the field but expect null.
  cityId: z.null().optional(),
});

export const listingSchema = z.discriminatedUnion("type", [
  businessListingSchema,
  placeListingSchema,
  toolListingSchema,
]);
export type Listing = z.infer<typeof listingSchema>;

/** Input accepted from the admin panel (server owns id and timestamps). */
export const listingInputSchema = z.discriminatedUnion("type", [
  businessListingSchema
    .omit({ id: true, createdAt: true, updatedAt: true, publishedAt: true })
    .strict(),
  placeListingSchema
    .omit({ id: true, createdAt: true, updatedAt: true, publishedAt: true })
    .strict(),
  toolListingSchema
    .omit({ id: true, createdAt: true, updatedAt: true, publishedAt: true })
    .strict(),
]);
export type ListingInput = z.infer<typeof listingInputSchema>;

export const articleFaqSchema = z.object({
  id: z.string().min(1).optional(),
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(3).max(3000),
  sortOrder: z.number().int().min(0).default(0),
});
export type ArticleFaq = z.infer<typeof articleFaqSchema>;
export const articleSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(5).max(220),
  slug: slugSchema,
  excerpt: z.string().trim().min(10).max(400),
  body: z.string().trim().min(1).max(100000),
  bodyFormat: articleBodyFormatSchema.default("markdown"),
  coverMediaId: z.string().min(1).optional().nullable(),
  // Legacy single-category field kept as the first selected category.
  categoryId: z.string().min(1).optional().nullable(),
  // Article-first taxonomy: one article can belong to a section, a topic
  // and a city category at the same time.
  categoryIds: z.array(z.string().min(1)).max(20).default([]),
  author: z.string().trim().min(2).max(120),
  status: publishStatusSchema.default("draft"),
  metaTitle: optionalText(160),
  metaDescription: optionalText(320),
  // Per-page SEO controls: canonical override (absolute URL) and noindex.
  canonicalUrl: optionalUrl,
  noindex: z.boolean().default(false),
  sourceType: sourceTypeSchema.default("research"),
  sourceUrl: optionalUrl,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  publishedAt: z.string().optional().nullable(),
  faqs: z.array(articleFaqSchema).max(50).default([]),
});
export type Article = z.infer<typeof articleSchema>;

export const articleInputSchema = articleSchema
  .omit({ id: true, createdAt: true, updatedAt: true, publishedAt: true })
  .strict();
export type ArticleInput = z.infer<typeof articleInputSchema>;

/**
 * Redirect destination validation using the URL parser. Site paths are
 * allowed; absolute destinations must parse as URLs with the https
 * protocol and a real hostname. Whitespace and control characters are
 * rejected before parsing so nothing can smuggle extra _redirects rules.
 */
export function isValidRedirectDestination(value: string): boolean {
  if (/[\s\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.startsWith("/")) {
    if (value.startsWith("//")) return false;
    return /^\/[a-z0-9\/_~.-]*$/i.test(value);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    value.startsWith("https://") &&
    url.protocol === "https:" &&
    url.hostname.includes(".") &&
    !url.username &&
    !url.password
  );
}

/** Snapshot exported by the admin API and consumed by the static public build. */
export const redirectSchema = z.object({
  id: z.string().min(1),
  fromPath: z
    .string()
    .regex(/^\/[a-z0-9\/-]*$/, "fromPath must be a lowercase site path"),
  toPath: z.string().min(1).max(2048).refine(isValidRedirectDestination, {
    message:
      "toPath must be a site path or a valid https URL without whitespace or control characters",
  }),
  statusCode: z
    .union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)])
    .default(301),
  createdAt: z.string().min(1),
});
export type Redirect = z.infer<typeof redirectSchema>;
export const redirectInputSchema = redirectSchema
  .omit({ id: true, createdAt: true })
  .strict();

/**
 * Search synonym group managed in the admin panel: searching any word in the
 * group also matches the others (e.g. قهوه‌خانه finds کافه). Exported in the
 * snapshot and baked into the static search index at publish time.
 */
export const searchSynonymSchema = z.object({
  id: z.string().min(1),
  term: z.string().trim().min(2).max(80),
  synonyms: z.array(z.string().trim().min(2).max(80)).min(1).max(20),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type SearchSynonym = z.infer<typeof searchSynonymSchema>;
export const searchSynonymInputSchema = searchSynonymSchema
  .omit({ id: true, createdAt: true, updatedAt: true })
  .strict()
  .refine((v) => !v.synonyms.includes(v.term), {
    message: "synonyms must not repeat the term",
  });

export const reviewStatusSchema = z.enum(["pending", "approved", "rejected"]);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

export const reviewSchema = z.object({
  id: z.string().min(1),
  listingId: z.string().min(1),
  authorName: z.string().trim().min(1).max(120),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(1).max(2000),
  status: reviewStatusSchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Review = z.infer<typeof reviewSchema>;

export const reviewInputSchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(3).max(2000),
});
export type ReviewInput = z.infer<typeof reviewInputSchema>;

export const reviewAggregateSchema = z.object({
  listingId: z.string().min(1),
  averageRating: z.number().min(1).max(5),
  reviewCount: z.number().int().min(1),
});
export type ReviewAggregate = z.infer<typeof reviewAggregateSchema>;

/**
 * Article comments: one per signed-in user per article, moderated like
 * reviews. displayName is chosen by the commenter (prefilled from their
 * profile name); authorImage is their profile image. adminReply is the
 * optional public reply written during moderation.
 */
export const articleCommentStatusSchema = reviewStatusSchema;
export type ArticleCommentStatus = ReviewStatus;

export const articleCommentSchema = z.object({
  id: z.string().min(1),
  articleId: z.string().min(1),
  displayName: z.string().trim().min(1).max(120),
  authorImage: z.string().max(2048).nullable().default(null),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(1).max(2000),
  status: articleCommentStatusSchema,
  adminReply: z.string().trim().min(1).max(2000).nullable().default(null),
  replyAt: z.string().min(1).nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ArticleComment = z.infer<typeof articleCommentSchema>;

/**
 * Submission accepted from the public article page. captchaToken comes
 * from GET /api/public/captcha (or the per-article captcha endpoint)
 * and captchaAnswer is the result of that math question, as a number
 * or a numeric string (Persian/Arabic digits are normalized). The
 * display name may arrive as displayName or name; output always uses
 * displayName.
 */
const captchaAnswerSchema = z
  .union([z.number().int(), z.string().trim().min(1).max(10)])
  .transform((value) => {
    if (typeof value === "number") return value;
    const normalized = value
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
    return /^-?\d+$/.test(normalized) ? Number(normalized) : Number.NaN;
  })
  .refine(
    (value) => Number.isInteger(value) && value >= -1000 && value <= 1000,
    { message: "captchaAnswer must be an integer" },
  );

export const articleCommentInputSchema = z
  .strictObject({
    displayName: z.string().trim().min(1).max(120).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    rating: z.number().int().min(1).max(5),
    body: z.string().trim().min(3).max(2000),
    captchaToken: z.string().min(1).max(512),
    captchaAnswer: captchaAnswerSchema,
  })
  .refine((value) => Boolean(value.displayName ?? value.name), {
    message: "displayName is required",
  })
  .transform((value) => ({
    displayName: (value.displayName ?? value.name) as string,
    rating: value.rating,
    body: value.body,
    captchaToken: value.captchaToken,
    captchaAnswer: value.captchaAnswer,
  }));
export type ArticleCommentInput = z.infer<typeof articleCommentInputSchema>;

export const mathCaptchaChallengeSchema = z.object({
  question: z.string().min(1),
  a: z.number().int(),
  b: z.number().int(),
  operator: z.enum(["+", "-"]),
  expiresAt: z.string().min(1),
  token: z.string().min(1),
});
export type MathCaptchaChallenge = z.infer<typeof mathCaptchaChallengeSchema>;

/**
 * Admin moderation: change status, set or clear (null or empty) the
 * admin reply, or both in one call. At least one field is required.
 */
export const articleCommentModerationSchema = z
  .strictObject({
    status: articleCommentStatusSchema.optional(),
    adminReply: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((value) => value.status !== undefined || value.adminReply !== undefined, {
    message: "status or adminReply is required",
  });
export type ArticleCommentModeration = z.infer<
  typeof articleCommentModerationSchema
>;

export const articleCommentAggregateSchema = z.object({
  articleId: z.string().min(1),
  averageRating: z.number().min(1).max(5),
  commentCount: z.number().int().min(1),
  // Alias of commentCount for schema.org AggregateRating consumers.
  reviewCount: z.number().int().min(1).optional(),
});
export type ArticleCommentAggregate = z.infer<
  typeof articleCommentAggregateSchema
>;

/**
 * Tool Q&A: threaded questions/replies on tool and alternatives pages.
 * Unlike article comments there is no rating and no one-per-user limit;
 * parentId links a reply to its parent message. Everything is pending
 * until the admin approves it in the panel.
 */
export const toolQaPageTypeSchema = z.enum(["tool", "alternatives"]);
export type ToolQaPageType = z.infer<typeof toolQaPageTypeSchema>;

export const toolQaSchema = z.object({
  id: z.string().min(1),
  listingId: z.string().min(1),
  pageType: toolQaPageTypeSchema,
  parentId: z.string().min(1).nullable().default(null),
  displayName: z.string().trim().min(1).max(120),
  authorImage: z.string().max(2048).nullable().default(null),
  body: z.string().trim().min(1).max(2000),
  status: articleCommentStatusSchema,
  // Official admin/agent answer (migration 0018), shown with the question.
  adminReply: z.string().trim().min(1).max(2000).nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ToolQa = z.infer<typeof toolQaSchema>;

export const toolQaInputSchema = z
  .strictObject({
    displayName: z.string().trim().min(1).max(120).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    body: z.string().trim().min(3).max(2000),
    pageType: toolQaPageTypeSchema,
    parentId: z.string().min(1).max(80).nullable().optional(),
    // Honeypot: real users never fill this hidden field.
    website: z.string().max(200).optional(),
    captchaToken: z.string().min(1).max(512),
    captchaAnswer: captchaAnswerSchema,
  })
  .refine((value) => Boolean(value.displayName ?? value.name), {
    message: "displayName is required",
  })
  .transform((value) => ({
    displayName: (value.displayName ?? value.name) as string,
    body: value.body,
    pageType: value.pageType,
    parentId: value.parentId ?? null,
    website: value.website ?? "",
    captchaToken: value.captchaToken,
    captchaAnswer: value.captchaAnswer,
  }));
export type ToolQaInput = z.infer<typeof toolQaInputSchema>;

export const toolQaModerationSchema = z
  .strictObject({
    status: articleCommentStatusSchema.optional(),
    adminReply: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((value) => value.status !== undefined || value.adminReply !== undefined, {
    message: "status or adminReply is required",
  });
export type ToolQaModeration = z.infer<typeof toolQaModerationSchema>;

export const pricingModelSchema = z.enum([
  "free",
  "freemium",
  "paid",
  "free_trial",
  "usage_based",
  "unknown",
]);
export const iranAvailabilitySchema = z.enum([
  "available",
  "limited",
  "unavailable",
  "not_verified",
]);
export const toolVerificationSchema = z.enum([
  "draft",
  "needs_review",
  "verified",
]);
const triState = z.boolean().nullable().optional();
const dateText = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}/)
  .optional()
  .nullable();
export const toolProfileSchema = z.object({
  listingId: z.string().min(1),
  documentationUrl: optionalUrl,
  pricingModel: pricingModelSchema.default("unknown"),
  pricingUrl: optionalUrl,
  pricingNotes: optionalText(1000),
  pricingVerifiedAt: dateText,
  isOpenSource: triState,
  license: optionalText(120),
  repositoryUrl: optionalUrl,
  selfHosting: triState,
  deploymentModel: optionalText(200),
  platforms: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  languages: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  apiAvailable: triState,
  originCountry: optionalText(100),
  iranAvailability: iranAvailabilitySchema.default("not_verified"),
  persianSupport: triState,
  paymentAccessibility: optionalText(500),
  registrationLimitations: optionalText(500),
  regionalRestrictions: optionalText(1000),
  iranNotes: optionalText(1000),
  iranVerifiedAt: dateText,
  verificationStatus: toolVerificationSchema.default("draft"),
  lastVerifiedAt: dateText,
  verificationNotes: optionalText(1000),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ToolProfile = z.infer<typeof toolProfileSchema>;
export const toolProfileInputSchema = toolProfileSchema
  .omit({ listingId: true, createdAt: true, updatedAt: true })
  .strict();
export const toolSourceTypeSchema = z.enum([
  "official_website",
  "official_documentation",
  "official_pricing",
  "official_repository",
  "official_announcement",
  "independent_review",
  "other",
]);
export const toolSourceSchema = z.object({
  id: z.string().min(1),
  listingId: z.string().min(1),
  url: httpsUrlSchema,
  title: z.string().trim().min(2).max(200),
  sourceType: toolSourceTypeSchema,
  checkedAt: dateText,
  notes: optionalText(1000),
  fields: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  status: publishStatusSchema.default("draft"),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ToolSource = z.infer<typeof toolSourceSchema>;
export const toolSourceInputSchema = toolSourceSchema
  .omit({ id: true, listingId: true, createdAt: true, updatedAt: true })
  .strict();
export const toolAlternativeSchema = z
  .object({
    toolId: z.string().min(1),
    alternativeToolId: z.string().min(1),
    reason: optionalText(1000),
    useCase: optionalText(500),
    differences: optionalText(1000),
    sortOrder: z.number().int().min(0).default(0),
    status: publishStatusSchema.default("draft"),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  })
  .refine((v) => v.toolId !== v.alternativeToolId, {
    message: "tool cannot alternative itself",
  });
export type ToolAlternative = z.infer<typeof toolAlternativeSchema>;
export const toolAlternativeInputSchema = z.strictObject({
  alternativeToolId: z.string().min(1),
  reason: optionalText(1000),
  useCase: optionalText(500),
  differences: optionalText(1000),
  sortOrder: z.number().int().min(0).default(0),
  status: publishStatusSchema.default("draft"),
});
export const articleToolRelationSchema = z.enum([
  "reviewed",
  "compared",
  "recommended",
  "alternative",
  "mentioned",
]);
export const articleToolSchema = z.object({
  articleId: z.string().min(1),
  toolId: z.string().min(1),
  relation: articleToolRelationSchema,
  sortOrder: z.number().int().min(0).default(0),
  note: optionalText(500),
});
export type ArticleTool = z.infer<typeof articleToolSchema>;
export const articleToolsInputSchema = z
  .strictObject({
    tools: z
      .array(articleToolSchema.omit({ articleId: true }).strict())
      .max(50),
  })
  .refine(
    (v) =>
      new Set(v.tools.map((t) => t.toolId + ":" + t.relation)).size ===
      v.tools.length,
  );
export const comparisonCriterionSchema = z.object({
  key: slugSchema,
  label: z.string().trim().min(2).max(160),
  values: z.record(z.string(), z.string().max(500).nullable()),
  note: optionalText(500),
  sortOrder: z.number().int().min(0).default(0),
});
const toolComparisonBaseSchema = z.object({
  id: z.string().min(1),
  articleId: z.string().min(1).optional().nullable(),
  title: z.string().trim().min(5).max(220),
  introduction: optionalText(2000),
  toolIds: z.array(z.string().min(1)).min(2).max(10),
  criteria: z.array(comparisonCriterionSchema.strict()).max(50).default([]),
  preferredUseCases: optionalText(2000),
  limitations: optionalText(2000),
  status: publishStatusSchema.default("draft"),
  lastReviewedAt: dateText,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export const toolComparisonSchema = toolComparisonBaseSchema.refine(
  (v) => new Set(v.toolIds).size === v.toolIds.length,
);
export type ToolComparison = z.infer<typeof toolComparisonSchema>;
export const toolComparisonInputSchema = toolComparisonBaseSchema
  .omit({ id: true, createdAt: true, updatedAt: true })
  .strict();
export type ToolComparisonInput = z.infer<typeof toolComparisonInputSchema>;
/**
 * Per-page SEO override managed from the panel «همه صفحات» section,
 * keyed by the public path. Every field is optional: null means
 * "keep the page default", so an override row changes nothing until
 * Arshia edits a value. Applied in BaseLayout by pathname and in the
 * sitemap filter (noindex or foreign canonical leaves the sitemap).
 */
export const pagePathSchema = z
  .string()
  .min(1)
  .max(300)
  .regex(/^\/(?:[a-z0-9-]+\/)*$/, "path must be a site path with trailing slash");
export const pageSeoOverrideSchema = z.object({
  path: pagePathSchema,
  metaTitle: optionalText(160),
  metaDescription: optionalText(320),
  canonicalUrl: optionalUrl,
  ogTitle: optionalText(160),
  ogDescription: optionalText(320),
  ogImage: optionalUrl,
  noindex: z.boolean().optional().nullable(),
  updatedAt: z.string().min(1),
});
export type PageSeoOverride = z.infer<typeof pageSeoOverrideSchema>;
export const pageSeoOverrideInputSchema = pageSeoOverrideSchema
  .omit({ updatedAt: true })
  .strict();
export type PageSeoOverrideInput = z.infer<typeof pageSeoOverrideInputSchema>;

export type SitePageType =
  | "static"
  | "section"
  | "category"
  | "article"
  | "business"
  | "tool"
  | "place"
  | "city"
  | "tool-alternatives"
  | "pagination";

export interface SitePageDefaults {
  metaTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  noindex: boolean;
}

export interface SitePage {
  path: string;
  label: string;
  type: SitePageType;
  /** Content status for dynamic pages; static pages are always live. */
  status: PublishStatus;
  note?: string;
  defaults: SitePageDefaults;
  override: PageSeoOverride | null;
}

const SITE = "https://arshiasdrl.ir";
/**
 * Static and section pages with their current live SEO defaults.
 * Mirror of the hardcoded BaseLayout props in apps/public/src/pages;
 * keep both in sync when a static page title or description changes.
 */
export const STATIC_SITE_PAGES: SitePage[] = [
  { path: "/", label: "صفحه اصلی", type: "static", status: "published", defaults: { metaTitle: "دایرکتوری | چیزی که دنبالشی، اینجاست", metaDescription: "دایرکتوری مقاله‌ای برای کشف کسب‌وکارها و خدمات، ابزارها و منابع آنلاین و مکان‌های ایران، با مقاله و راهنمای بررسی‌شده، منبع و تاریخ آخرین بررسی.", canonicalUrl: `${SITE}/`, noindex: false }, override: null },
  { path: "/articles/", label: "مقالات", type: "section", status: "published", defaults: { metaTitle: "مقالات | دایرکتوری", metaDescription: "راهنماها، مطالب آموزشی و تازه‌ترین نکات برای انتخاب بهتر و شناخت دنیای کسب‌وکارها، ابزارها و مکان‌ها.", canonicalUrl: `${SITE}/articles/`, noindex: false }, override: null },
  { path: "/alternatives/", label: "جایگزین‌ها", type: "section", status: "published", defaults: { metaTitle: "جایگزین‌های ایرانی و متن‌باز برای ابزارهای معروف | دایرکتوری", metaDescription: "جایگزین‌های ایرانی و متن‌باز برای ابزارهای معروف؛ هر کارت با لوگوی واقعی محصول، مدل قیمت یا لایسنس و ابزاری که جایش را می‌گیرد، با اطلاعات بررسی‌شده در پنل.", canonicalUrl: `${SITE}/alternatives/`, noindex: false }, override: null },
  { path: "/categories/", label: "همه دسته‌بندی‌ها", type: "section", status: "published", defaults: { metaTitle: "دسته‌بندی‌ها | دایرکتوری", metaDescription: "همه دسته‌بندی‌های دایرکتوری: کسب‌وکارها و خدمات، ابزارها و منابع و مکان‌های ایران، با زیردسته‌ها برای رسیدن سریع‌تر به چیزی که دنبالشی.", canonicalUrl: `${SITE}/categories/`, noindex: false }, override: null },
  { path: "/businesses/", label: "کسب‌وکارها و خدمات", type: "section", status: "published", defaults: { metaTitle: "کسب‌وکارها و خدمات ایران | دایرکتوری", metaDescription: "مقاله‌ها و راهنماهای کسب‌وکارها و خدمات در ایران؛ از بهترین کافه‌ها تا خدمات تخصصی شهرها.", canonicalUrl: `${SITE}/businesses/`, noindex: false }, override: null },
  { path: "/tools/", label: "ابزارها و منابع", type: "section", status: "published", defaults: { metaTitle: "ابزارها و منابع آنلاین | دایرکتوری", metaDescription: "مقاله‌ها و راهنماهای نرم‌افزارها، ابزارهای هوش مصنوعی، سرویس‌های آنلاین و منابع کاربردی.", canonicalUrl: `${SITE}/tools/`, noindex: false }, override: null },
  { path: "/places/", label: "مکان‌ها و راهنمای شهر", type: "section", status: "published", defaults: { metaTitle: "مکان‌ها و راهنمای شهرهای ایران | دایرکتوری", metaDescription: "مقاله‌ها و راهنماهای مکان‌ها، جاهای دیدنی و شهرهای ایران.", canonicalUrl: `${SITE}/places/`, noindex: false }, override: null },
  { path: "/about/", label: "درباره من", type: "static", status: "published", defaults: { metaTitle: "درباره من | دایرکتوری", metaDescription: "چرا این دایرکتوری را ساختم؟ ترکیب ساخت یک محصول واقعی و تمرین عملی سئو؛ آزمایشگاه عملی برای کشف کسب‌وکارها، ابزارها و مکان‌های ایران.", canonicalUrl: `${SITE}/about/`, noindex: false }, override: null },
  { path: "/contact/", label: "تماس با من", type: "static", status: "published", defaults: { metaTitle: "تماس با من | دایرکتوری", metaDescription: "برای پیشنهاد اصلاح اطلاعات، معرفی کسب‌وکار، ابزار یا مکان، یا هر بازخوردی درباره دایرکتوری با من در تماس باش.", canonicalUrl: `${SITE}/contact/`, noindex: false }, override: null },
  { path: "/methodology/", label: "روش بررسی اطلاعات", type: "static", status: "published", defaults: { metaTitle: "روش بررسی اطلاعات | دایرکتوری", metaDescription: "اطلاعات هر مدخل پیش از انتشار از نظر منبع، صحت و کاربردی بودن بررسی می‌شود؛ مراحل بررسی و شفافیت درباره منابع اطلاعات در دایرکتوری.", canonicalUrl: `${SITE}/methodology/`, noindex: false }, override: null },
  { path: "/disclaimer/", label: "سلب مسئولیت", type: "static", status: "published", defaults: { metaTitle: "سلب مسئولیت | دایرکتوری", metaDescription: "اطلاعات دایرکتوری با هدف معرفی و اطلاع‌رسانی منتشر می‌شوند و تضمین صحت یا به‌روز بودن تمام اطلاعات در همه زمان‌ها وجود ندارد.", canonicalUrl: `${SITE}/disclaimer/`, noindex: false }, override: null },
  { path: "/terms/", label: "شرایط استفاده", type: "static", status: "published", defaults: { metaTitle: "شرایط استفاده از وب‌سایت | دایرکتوری", metaDescription: "شرایط استفاده از دایرکتوری؛ ماهیت خدمات، استفاده مجاز از محتوا، رفتارهای ممنوع، مالکیت فکری و راه ارتباطی.", canonicalUrl: `${SITE}/terms/`, noindex: false }, override: null },
  { path: "/privacy/", label: "حریم خصوصی", type: "static", status: "published", defaults: { metaTitle: "سیاست حفظ حریم خصوصی | دایرکتوری", metaDescription: "در این صفحه توضیح می‌دهم هنگام بازدید از دایرکتوری چه اطلاعاتی ممکن است جمع‌آوری شوند و چگونه از آن‌ها محافظت می‌شود.", canonicalUrl: `${SITE}/privacy/`, noindex: false }, override: null },
  { path: "/search/", label: "جستجو", type: "static", status: "published", note: "صفحه جستجو همیشه نوایندکس است و در سایت‌مپ نیست.", defaults: { metaTitle: "جستجو | دایرکتوری", metaDescription: "جستجو در کسب‌وکارها، ابزارها، مکان‌ها و مقاله‌های دایرکتوری.", canonicalUrl: `${SITE}/search/`, noindex: true }, override: null },
  { path: "/login/", label: "ورود", type: "static", status: "published", note: "صفحه ورود همیشه نوایندکس است و در سایت‌مپ نیست.", defaults: { metaTitle: "ورود | دایرکتوری", metaDescription: "ورود کاربران برای ثبت نظر و امتیاز در دایرکتوری.", canonicalUrl: `${SITE}/login/`, noindex: true }, override: null },
  { path: "/404/", label: "صفحه پیدا نشد (۴۰۴)", type: "static", status: "published", note: "برای هر آدرس ناموجود نشان داده می‌شود و همیشه نوایندکس است.", defaults: { metaTitle: "صفحه پیدا نشد | دایرکتوری", metaDescription: "این صفحه در دایرکتوری وجود ندارد یا جابه‌جا شده است.", canonicalUrl: `${SITE}/404/`, noindex: true }, override: null },
];

export const publicContentSnapshotSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string().min(1),
  categories: z.array(categorySchema),
  cities: z.array(citySchema),
  listings: z.array(listingSchema),
  articles: z.array(articleSchema),
  media: z.array(mediaSchema),
  redirects: z.array(redirectSchema).default([]),
  // Approved reviews only, plus their per-listing aggregate. Both default
  // empty so snapshots exported before reviews existed still parse.
  reviews: z.array(reviewSchema).default([]),
  reviewAggregates: z.array(reviewAggregateSchema).default([]),
  // Approved article comments for published articles, plus aggregates.
  // Articles are exported in full on every page, so these are too.
  articleComments: z.array(articleCommentSchema).default([]),
  articleCommentAggregates: z.array(articleCommentAggregateSchema).default([]),
  // Approved tool Q&A only (threaded via parentId).
  toolQa: z.array(toolQaSchema).default([]),
  toolProfiles: z.array(toolProfileSchema).default([]),
  toolSources: z.array(toolSourceSchema).default([]),
  toolAlternatives: z.array(toolAlternativeSchema).default([]),
  articleTools: z.array(articleToolSchema).default([]),
  toolComparisons: z.array(toolComparisonSchema).default([]),
  searchSynonyms: z.array(searchSynonymSchema).default([]),
  pageSeoOverrides: z.array(pageSeoOverrideSchema).default([]),
});
export type PublicContentSnapshot = z.infer<typeof publicContentSnapshotSchema>;

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).optional(),
});

export const LISTING_ROUTE_SEGMENT: Record<ListingType, string> = {
  business: "businesses",
  place: "places",
  tool: "tools",
};

export function listingPath(listing: Pick<Listing, "type" | "slug">): string {
  return `/${LISTING_ROUTE_SEGMENT[listing.type]}/${listing.slug}/`;
}

/**
 * Default meta for a tool detail page (/tools/{slug}/), shared by the
 * public template and the panel «همه صفحات» inventory so both always
 * show the same title and description. A panel-set metaTitle or
 * metaDescription still wins over these defaults. The alternative
 * relation is the strongest search signal a tool page has («جایگزین
 * متن‌باز ChatGPT»), so it belongs in the title, not only on the page.
 */
export function toolDetailMetaDefaults(input: {
  name: string;
  summary: string;
  /** Famous tool this one replaces, when a published relation exists. */
  replacesName?: string | undefined;
  /** «متن‌باز» or «ایرانی» when known; omitted otherwise. */
  kindLabel?: string | undefined;
  /** True when other tools are listed as alternatives to this one. */
  hasAlternatives?: boolean | undefined;
}): { metaTitle: string; metaDescription: string } {
  const { name, replacesName, kindLabel, hasAlternatives } = input;
  const summary = input.summary.trim().replace(/[.!؟。]+$/u, "");
  if (replacesName) {
    const kind = kindLabel ? `${kindLabel} ` : "";
    return {
      metaTitle: `${name} چیه؟ جایگزین ${kind}${replacesName} | دایرکتوری`,
      metaDescription: `${summary}. ${name} جایگزین ${kind}${replacesName} است؛ قابلیت‌ها و کاربردش را اینجا ببین.`,
    };
  }
  if (hasAlternatives) {
    return {
      metaTitle: `${name} چیه؟ جایگزین‌هاش رو ببین | دایرکتوری`,
      metaDescription: `${summary}. جایگزین‌های بررسی‌شده ${name} را اینجا ببین.`,
    };
  }
  return {
    metaTitle: `${name} | دایرکتوری`,
    metaDescription: input.summary,
  };
}
