import {
  listingPath,
  type Article,
  type Category,
  type City,
  type Listing,
  type ReviewAggregate,
  type SearchSynonym,
  type ToolAlternative,
  type ToolProfile,
} from "@directory/shared";
import type { SearchIndex, SearchItem } from "./search-client";

/**
 * Pure builder for the static /search-index.json, kept apart from the
 * Astro endpoint so it is unit-testable without the content snapshot.
 * The endpoint feeds it the snapshot arrays; published-only filtering
 * happens here so a draft can never leak into search through a caller
 * that forgot to filter.
 *
 * Every published listing (business / place / tool) is indexed, not
 * just categories and articles: the hero dropdown, /search/ and the
 * trending row all promise listings. A tool is also findable by the
 * famous tool it replaces («HubSpot» and «جایگزین HubSpot» find دیدار)
 * and a famous tool by its alternatives' names. Rating/reviewCount
 * come from the approved-review aggregate only; absent aggregate means
 * rating null and popularity 0, never an invented score.
 */
export interface SearchIndexSource {
  categories: Category[];
  cities: City[];
  listings: Listing[];
  articles: Article[];
  toolAlternatives: ToolAlternative[];
  toolProfiles?: ToolProfile[];
  reviewAggregates: ReviewAggregate[];
  searchSynonyms: SearchSynonym[];
}

export interface SearchIndexPaths {
  categoryPath: (category: Category) => string;
  articlePath: (article: Pick<Article, "slug">) => string;
}

/** Defaults mirror lib/content; the endpoint passes the real helpers. */
const defaultPaths: SearchIndexPaths = {
  categoryPath: (category) => {
    if (!category.parentId && category.listingType === "business")
      return "/businesses/";
    if (!category.parentId && category.listingType === "tool") return "/tools/";
    if (!category.parentId && category.listingType === "place")
      return "/places/";
    return `/categories/${category.slug}/`;
  },
  articlePath: (article) => `/articles/${article.slug}/`,
};

const slugWords = (slug: string): string => slug.replace(/-/g, " ");

const attrText = (listing: Listing, key: string): string => {
  const value = listing.attributes?.[key];
  return typeof value === "string" ? value.trim() : "";
};

export function buildSearchIndex(
  source: SearchIndexSource,
  paths: SearchIndexPaths = defaultPaths,
): SearchIndex {
  const categories = source.categories.filter((c) => c.status === "published");
  const cities = source.cities.filter((c) => c.status === "published");
  const listings = source.listings.filter((l) => l.status === "published");
  const articles = source.articles.filter((a) => a.status === "published");

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const cityById = new Map(cities.map((c) => [c.id, c]));
  const listingById = new Map(listings.map((l) => [l.id, l]));
  const aggregateByListing = new Map(
    source.reviewAggregates.map((a) => [a.listingId, a]),
  );
  const profileByListing = new Map(
    (source.toolProfiles ?? []).map((p) => [p.listingId, p]),
  );

  // Published alternative relations between two published tools only.
  const replaces = new Map<string, Listing[]>(); // alternative -> famous
  const alternativesOf = new Map<string, Listing[]>(); // famous -> alternatives
  for (const relation of source.toolAlternatives) {
    if (relation.status !== "published") continue;
    const famous = listingById.get(relation.toolId);
    const alternative = listingById.get(relation.alternativeToolId);
    if (!famous || !alternative) continue;
    if (famous.type !== "tool" || alternative.type !== "tool") continue;
    replaces.set(alternative.id, [
      ...(replaces.get(alternative.id) ?? []),
      famous,
    ]);
    alternativesOf.set(famous.id, [
      ...(alternativesOf.get(famous.id) ?? []),
      alternative,
    ]);
  }

  // Category popularity = published listings + articles in it, rolled
  // up to ancestors. City popularity = published listings in it.
  const categoryPopularity = new Map<string, number>();
  const bumpCategory = (categoryId: string | null | undefined) => {
    let current = categoryId ? categoryById.get(categoryId) : undefined;
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      categoryPopularity.set(
        current.id,
        (categoryPopularity.get(current.id) ?? 0) + 1,
      );
      current = current.parentId
        ? categoryById.get(current.parentId)
        : undefined;
    }
  };
  const cityPopularity = new Map<string, number>();
  for (const listing of listings) {
    bumpCategory(listing.categoryId);
    if (listing.cityId && cityById.has(listing.cityId)) {
      cityPopularity.set(
        listing.cityId,
        (cityPopularity.get(listing.cityId) ?? 0) + 1,
      );
    }
  }
  for (const article of articles) {
    const ids = article.categoryIds?.length
      ? article.categoryIds
      : article.categoryId
        ? [article.categoryId]
        : [];
    [...new Set(ids)].forEach((id) => bumpCategory(id));
  }

  const listingItem = (listing: Listing): SearchItem => {
    const aggregate = aggregateByListing.get(listing.id);
    const rating =
      aggregate && aggregate.reviewCount > 0 ? aggregate.averageRating : null;
    const reviewCount = rating === null ? 0 : aggregate!.reviewCount;
    const replacedTools = replaces.get(listing.id) ?? [];
    const alternativeTools = alternativesOf.get(listing.id) ?? [];
    const profile = profileByListing.get(listing.id);
    const keywords = [
      slugWords(listing.slug),
      attrText(listing, "category"),
      attrText(listing, "chip"),
      attrText(listing, "kind") === "ir" ||
      /ایران|iran/i.test(profile?.originCountry ?? "")
        ? "ایرانی"
        : "",
      profile?.isOpenSource === true ? "متن‌باز" : "",
      // «جایگزین HubSpot» must land on the alternative, not HubSpot
      // itself, so the جایگزین prefix only goes on this direction.
      ...replacedTools.map(
        (tool) => `جایگزین ${tool.name} ${slugWords(tool.slug)}`,
      ),
      ...alternativeTools.map((tool) => `${tool.name} ${slugWords(tool.slug)}`),
    ]
      .filter(Boolean)
      .join(" ");
    return {
      title: listing.name,
      summary: listing.summary,
      url: listingPath(listing),
      type: listing.type,
      category:
        (listing.categoryId
          ? categoryById.get(listing.categoryId)?.name
          : undefined) ??
        (attrText(listing, "category") || attrText(listing, "chip")),
      city: listing.cityId ? (cityById.get(listing.cityId)?.name ?? "") : "",
      keywords,
      ...(replacedTools.length
        ? { alternativeOf: replacedTools.map((t) => t.name).join("، ") }
        : {}),
      rating,
      reviewCount,
      popularity: rating === null ? 0 : rating * Math.log1p(reviewCount),
    };
  };

  const items: SearchItem[] = [
    ...categories.map((category) => ({
      title: category.name,
      summary: category.description ?? "",
      url: paths.categoryPath(category),
      type: "category",
      category: category.parentId
        ? (categoryById.get(category.parentId)?.name ?? "")
        : "",
      city: "",
      keywords: slugWords(category.slug),
      rating: null,
      reviewCount: 0,
      popularity: categoryPopularity.get(category.id) ?? 0,
    })),
    ...listings.map(listingItem),
    ...cities.map((city) => ({
      title: city.name,
      summary: city.description ?? "",
      url: `/cities/${city.slug}/`,
      type: "city",
      category: city.province,
      city: "",
      keywords: slugWords(city.slug),
      rating: null,
      reviewCount: 0,
      popularity: cityPopularity.get(city.id) ?? 0,
    })),
    ...articles.map((article) => {
      const ids = article.categoryIds?.length
        ? article.categoryIds
        : article.categoryId
          ? [article.categoryId]
          : [];
      return {
        title: article.title,
        summary: article.excerpt,
        url: paths.articlePath(article),
        type: "article",
        category: [...new Set(ids)]
          .map((id) => categoryById.get(id)?.name)
          .filter(Boolean)
          .join("، "),
        city: "",
        keywords: slugWords(article.slug),
        rating: null,
        reviewCount: 0,
        popularity: 0,
      };
    }),
  ];

  return {
    items,
    synonyms: source.searchSynonyms.map((group) => ({
      term: group.term,
      synonyms: group.synonyms,
    })),
  };
}
