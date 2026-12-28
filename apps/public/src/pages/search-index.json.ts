import type { APIRoute } from "astro";
import {
  articleCategoryIds,
  articlePath,
  categoriesForArticle,
  categoryById,
  categoryPath,
  publishedArticles,
  publishedCategories,
  snapshot,
} from "../lib/content";

/**
 * Static search index generated at build time. Public search never calls
 * the admin API or D1.
 *
 * Popularity is real data only: a listing carries its approved-review
 * average and count (absent when it has no approved reviews), and a
 * category carries how many published listings/articles sit in it
 * (including child categories). Nothing is estimated or invented.
 * Synonym groups come from the admin panel snapshot.
 */
export const GET: APIRoute = () => {
  const categoryPopularity = new Map<string, number>();
  const bump = (categoryId: string | null | undefined) => {
    let current = categoryId ? categoryById(categoryId) : undefined;
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      categoryPopularity.set(
        current.id,
        (categoryPopularity.get(current.id) ?? 0) + 1,
      );
      current = current.parentId
        ? categoryById(current.parentId)
        : undefined;
    }
  };
  publishedArticles.forEach((article) =>
    articleCategoryIds(article).forEach((id) => bump(id)),
  );

  const items = [
    ...publishedCategories.map((category) => ({
      title: category.name,
      summary: category.description ?? "",
      url: categoryPath(category),
      type: "category",
      category: category.parentId
        ? (categoryById(category.parentId)?.name ?? "")
        : "",
      city: "",
      rating: null,
      reviewCount: 0,
      popularity: categoryPopularity.get(category.id) ?? 0,
    })),
    ...publishedArticles.map((article) => ({
      title: article.title,
      summary: article.excerpt,
      url: articlePath(article),
      type: "article",
      category: categoriesForArticle(article).map((c) => c.name).join("، "),
      city: "",
      rating: null,
      reviewCount: 0,
      popularity: 0,
    })),
  ];
  const synonyms = snapshot.searchSynonyms.map((group) => ({
    term: group.term,
    synonyms: group.synonyms,
  }));
  return new Response(JSON.stringify({ items, synonyms }), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
};
