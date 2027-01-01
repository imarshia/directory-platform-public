import type { APIRoute } from "astro";
import { articlePath, categoryPath, snapshot } from "../lib/content";
import { buildSearchIndex } from "../lib/search-index";

/**
 * Static search index generated at build time. Public search never calls
 * the admin API or D1.
 *
 * Covers published categories, listings (businesses, places, tools),
 * cities and articles. Tools carry the names of the famous tools they
 * replace (and vice versa) as hidden keywords, so «HubSpot» and
 * «جایگزین HubSpot» both find the alternative. Popularity is real data
 * only: a listing carries its approved-review average and count (absent
 * when it has no approved reviews), and a category/city carries how
 * many published listings/articles sit in it. Nothing is invented.
 * Synonym groups come from the admin panel snapshot.
 */
export const GET: APIRoute = () => {
  const index = buildSearchIndex(
    {
      categories: snapshot.categories,
      cities: snapshot.cities,
      listings: snapshot.listings,
      articles: snapshot.articles,
      toolAlternatives: snapshot.toolAlternatives,
      toolProfiles: snapshot.toolProfiles,
      reviewAggregates: snapshot.reviewAggregates,
      searchSynonyms: snapshot.searchSynonyms,
    },
    { categoryPath, articlePath },
  );
  return new Response(JSON.stringify(index), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
};
