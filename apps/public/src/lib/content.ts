import {
  publicContentSnapshotSchema,
  type Article,
  type Category,
  type City,
  type Listing,
  type ListingType,
  type Media,
  type Review,
  type ReviewAggregate,
  type PublicContentSnapshot,
} from "@directory/shared";
import snapshotJson from "../data/generated/public-content.json";

/**
 * Build-time content snapshot. The publishing workflow replaces
 * src/data/generated/public-content.json with the protected export from the
 * admin API before `astro build`. The public site never queries D1 at runtime.
 */
export const snapshot: PublicContentSnapshot =
  publicContentSnapshotSchema.parse(snapshotJson);

export const publishedCategories = snapshot.categories.filter(
  (c) => c.status === "published",
);
export const publishedCities = snapshot.cities.filter(
  (c) => c.status === "published",
);
export const publishedListings = snapshot.listings.filter(
  (l) => l.status === "published",
);
export const publishedArticles = snapshot.articles.filter(
  (a) => a.status === "published",
);

export function listingsByType(type: ListingType): Listing[] {
  return publishedListings.filter((l) => l.type === type);
}

export function categoryById(
  id: string | null | undefined,
): Category | undefined {
  return publishedCategories.find((c) => c.id === id);
}

export function cityById(id: string | null | undefined): City | undefined {
  return publishedCities.find((c) => c.id === id);
}

export function mediaById(id: string | null | undefined): Media | undefined {
  return snapshot.media.find((m) => m.id === id);
}

/** Public media is copied into the static build by scripts/sync-public-media.ts. */
export function mediaPublicPath(media: Media): string {
  const ext = media.filename.includes(".")
    ? media.filename.slice(media.filename.lastIndexOf("."))
    : "";
  return `/media/${media.id}${ext}`;
}

export function relatedListings(listing: Listing, limit = 3): Listing[] {
  return publishedListings
    .filter(
      (l) =>
        l.id !== listing.id &&
        l.type === listing.type &&
        (l.categoryId === listing.categoryId || l.cityId === listing.cityId),
    )
    .slice(0, limit);
}

export function articlePath(article: Pick<Article, "slug">): string {
  return `/articles/${article.slug}/`;
}

/** Article-list template: newest first, 12 cards per page (Blogs frame). */
export const ARTICLES_PER_PAGE = 12;

export const sortedPublishedArticles = [...publishedArticles].sort((a, b) =>
  (b.publishedAt ?? b.updatedAt).localeCompare(a.publishedAt ?? a.updatedAt),
);

export const articleListTotalPages = Math.max(
  1,
  Math.ceil(sortedPublishedArticles.length / ARTICLES_PER_PAGE),
);

export function articleListPath(page: number): string {
  return page <= 1 ? "/articles/" : `/articles/${page}/`;
}

export function articlesForListPage(page: number): Article[] {
  const start = (page - 1) * ARTICLES_PER_PAGE;
  return sortedPublishedArticles.slice(start, start + ARTICLES_PER_PAGE);
}

/** Approved reviews baked into the snapshot at publish time. */
export function reviewsForListing(listingId: string): Review[] {
  return snapshot.reviews.filter(
    (r) => r.listingId === listingId && r.status === "approved",
  );
}

export function reviewAggregateForListing(
  listingId: string,
): ReviewAggregate | undefined {
  return snapshot.reviewAggregates.find((a) => a.listingId === listingId);
}

export const toolProfileFor = (id: string) =>
  snapshot.toolProfiles.find((p) => p.listingId === id);
export const toolSourcesFor = (id: string) =>
  snapshot.toolSources.filter(
    (s) => s.listingId === id && s.status === "published",
  );
export const alternativesFor = (id: string) =>
  snapshot.toolAlternatives
    .filter((a) => a.toolId === id && a.status === "published")
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((a) => ({
      relation: a,
      tool: publishedListings.find(
        (l) => l.id === a.alternativeToolId && l.type === "tool",
      ),
    }))
    .filter((x) => x.tool);
export const alternativeFor = (id: string) =>
  snapshot.toolAlternatives
    .filter((a) => a.alternativeToolId === id && a.status === "published")
    .map((a) =>
      publishedListings.find((l) => l.id === a.toolId && l.type === "tool"),
    )
    .filter(Boolean);
/**
 * Related tools for the tool detail page «موارد مرتبط» section: the
 * same AlternativeCards as the alternatives listing, so alternative
 * tools are preferred. Same category and sharing a replaced famous
 * tool rank first; the rest fills with the newest alternatives so
 * the section is never a lonely single card on a small catalog.
 */
export function relatedTools(listing: Listing, limit = 6): Listing[] {
  const replacedIds = new Set(
    (alternativeFor(listing.id).filter(Boolean) as Listing[]).map((t) => t.id),
  );
  const categoryLabel = listing.attributes?.category;
  return publishedListings
    .filter((l) => l.id !== listing.id && l.type === "tool")
    .map((tool) => {
      let score = 0;
      if (listing.categoryId && tool.categoryId === listing.categoryId) score += 4;
      if (
        categoryLabel &&
        tool.attributes?.category === categoryLabel
      )
        score += 2;
      const toolReplaces = alternativeFor(tool.id).filter(Boolean) as Listing[];
      if (toolReplaces.some((t) => replacedIds.has(t.id))) score += 3;
      if (toolReplaces.length > 0) score += 2;
      return { tool, score };
    })
    .sort(
      (a, b) =>
        b.score - a.score || b.tool.updatedAt.localeCompare(a.tool.updatedAt),
    )
    .slice(0, limit)
    .map((entry) => entry.tool);
}
export const articleToolsFor = (id: string) =>
  snapshot.articleTools
    .filter((a) => a.articleId === id)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((a) => ({
      relation: a,
      tool: publishedListings.find(
        (l) => l.id === a.toolId && l.type === "tool",
      ),
    }))
    .filter((x) => x.tool);
export const comparisonsForArticle = (id: string) =>
  snapshot.toolComparisons.filter(
    (c) => c.articleId === id && c.status === "published",
  );
export const listingById = (id: string) =>
  publishedListings.find((l) => l.id === id);

export const commentsForArticle=(id:string)=>snapshot.articleComments.filter(c=>c.articleId===id&&c.status==="approved");
export const commentAggregateForArticle=(id:string)=>snapshot.articleCommentAggregates.find(a=>a.articleId===id);
export const qaForTool=(id:string,pageType:"tool"|"alternatives")=>(snapshot.toolQa??[]).filter(q=>q.listingId===id&&q.pageType===pageType&&q.status==="approved");

/** Article-first taxonomy helpers. */
export function articleCategoryIds(article: Article): string[] {
  const ids = article.categoryIds?.length
    ? article.categoryIds
    : article.categoryId
      ? [article.categoryId]
      : [];
  return [...new Set(ids)];
}

export function categoriesForArticle(article: Article): Category[] {
  return articleCategoryIds(article)
    .map((id) => categoryById(id))
    .filter((c): c is Category => Boolean(c));
}

export function categoryAncestors(category: Category): Category[] {
  const result: Category[] = [];
  const seen = new Set<string>([category.id]);
  let parent = category.parentId ? categoryById(category.parentId) : undefined;
  while (parent && !seen.has(parent.id)) {
    result.push(parent);
    seen.add(parent.id);
    parent = parent.parentId ? categoryById(parent.parentId) : undefined;
  }
  return result;
}

export function articleBelongsToCategory(
  article: Article,
  categoryId: string,
): boolean {
  return categoriesForArticle(article).some(
    (category) =>
      category.id === categoryId ||
      categoryAncestors(category).some((ancestor) => ancestor.id === categoryId),
  );
}

export function articlesForCategory(categoryId: string): Article[] {
  return sortedPublishedArticles.filter((article) =>
    articleBelongsToCategory(article, categoryId),
  );
}

export function articlesForSection(type: ListingType): Article[] {
  const roots = publishedCategories.filter(
    (category) => !category.parentId && category.listingType === type,
  );
  const ids = new Set(roots.map((category) => category.id));
  return sortedPublishedArticles.filter((article) =>
    categoriesForArticle(article).some(
      (category) =>
        ids.has(category.id) ||
        categoryAncestors(category).some((ancestor) => ids.has(ancestor.id)),
    ),
  );
}

export function categoryPath(category: Category): string {
  if (!category.parentId && category.listingType === "business")
    return "/businesses/";
  if (!category.parentId && category.listingType === "tool") return "/tools/";
  if (!category.parentId && category.listingType === "place") return "/places/";
  return `/categories/${category.slug}/`;
}

export function articleCountForCategory(categoryId: string): number {
  return articlesForCategory(categoryId).length;
}

/** Panel «همه صفحات» SEO overrides, keyed by public path. */
const pageSeoByPath = new Map(
  snapshot.pageSeoOverrides.map((override) => [override.path, override]),
);
export function pageSeoFor(path: string) {
  return pageSeoByPath.get(path) ?? null;
}
