/**
 * Shared client-side search over the static /search-index.json.
 * Used by the hero search dropdown and the /search/ page so both rank
 * identically. No API or D1 calls: everything ships in the static index.
 *
 * - Persian normalization (ي ك ة آ, ZWNJ, diacritics, tatweel,
 *   Persian/Arabic digits, punctuation as token separators)
 * - Synonym groups managed in the admin panel: searching any word in a
 *   group also matches the others (قهوه‌خانه finds کافه)
 * - Typo tolerance (bounded edit distance)
 * - Popularity boost from real data only: approved-review rating/count
 *   for listings, published-content count for categories/cities.
 *   Items without real signals get no boost; nothing is invented.
 */

export interface SearchItem {
  title: string;
  summary: string;
  url: string;
  type: string;
  category: string;
  city: string;
  /** Hidden searchable terms: slug, alternative/replaced tool names. */
  keywords?: string;
  /** Famous tool(s) this listing replaces, shown in result meta. */
  alternativeOf?: string;
  rating?: number | null;
  reviewCount?: number;
  popularity?: number;
}

export interface SynonymGroup {
  term: string;
  synonyms: string[];
}

export interface SearchIndex {
  items: SearchItem[];
  synonyms: SynonymGroup[];
}

export const normalizeFa = (text: string): string =>
  (text || "")
    .replace(/[يىئ]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/[آأإٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[ً-ٰٟ]/g, "")
    .replace(/ـ/g, "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    // ZWNJ/ZWJ and punctuation separate tokens, so «نرم‌افزار»,
    // «نرم افزار», "app-flowy" and "app flowy" all tokenize alike.
    .replace(/[‌‍،؛؟«»"''`´()[\]{}<>/\\|@#$%^&*_+=~:;,.!?-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = cur[0]!;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      rowMin = Math.min(rowMin, cur[j]!);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

const fuzzyToken = (token: string, word: string): boolean => {
  if (word.length >= 3 && word.startsWith(token)) return true;
  const max = token.length >= 8 ? 2 : token.length >= 4 ? 1 : 0;
  return max > 0 && editDistance(token, word, max) <= max;
};

/**
 * One normalized query token against one normalized haystack: substring
 * or the same bounded typo tolerance searchItems uses. Shared with the
 * alternatives toolbar filter so both boxes match identically.
 */
export function tokenMatchesText(token: string, normalizedText: string): boolean {
  if (!token) return true;
  if (normalizedText.includes(token)) return true;
  return normalizedText.split(" ").some((word) => fuzzyToken(token, word));
}

/**
 * Map of normalized word -> set of equivalent normalized words (its whole
 * synonym group). Multi-word terms (هوش مصنوعی) map by their full phrase
 * and also register each word so partial typing still expands.
 */
export function buildSynonymMap(
  groups: SynonymGroup[],
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const group of groups) {
    const words = [group.term, ...group.synonyms]
      .map(normalizeFa)
      .filter(Boolean);
    const set = new Set(words);
    for (const word of words) {
      const existing = map.get(word);
      if (existing) set.forEach((w) => existing.add(w));
      else map.set(word, new Set(set));
    }
  }
  return map;
}

/** Equivalent forms of one query token, including itself. */
function expandToken(
  token: string,
  synonyms: Map<string, Set<string>>,
): string[] {
  const direct = synonyms.get(token);
  if (direct) return [...direct];
  // Token is one word of a multi-word synonym (e.g. قهوه in قهوه خانه):
  // expand to the groups that contain a phrase including this word.
  const found = new Set<string>([token]);
  for (const [phrase, set] of synonyms) {
    if (phrase.split(" ").includes(token)) set.forEach((w) => found.add(w));
  }
  return [...found];
}

function tokenScore(
  item: SearchItem,
  token: string,
  synonyms: Map<string, Set<string>>,
): number {
  const title = normalizeFa(item.title);
  const meta = normalizeFa(
    [item.category, item.city, item.keywords ?? ""].join(" "),
  );
  const summary = normalizeFa(item.summary);
  const words = `${title} ${meta}`.split(" ");
  let best = -1;
  for (const form of expandToken(token, synonyms)) {
    const viaSynonym = form !== token;
    // Synonym matches score slightly below the same direct match so exact
    // wording still wins, but they always count as a real match.
    const penalty = viaSynonym ? 6 : 0;
    let score = -1;
    if (title === form) score = 100;
    else if (title.startsWith(form)) score = 60;
    else if (title.includes(form)) score = 40;
    else if (meta.includes(form)) score = 20;
    else if (summary.includes(form)) score = 8;
    else if (!viaSynonym && words.some((w) => fuzzyToken(form, w)))
      score = 12; // typo match
    if (score >= 0) best = Math.max(best, score - penalty);
  }
  return best;
}

/**
 * Popularity boost, capped so text relevance always dominates: a listing
 * with rating 5 and many approved reviews gains at most ~15 points,
 * a category full of published content at most ~10.
 */
function popularityBoost(item: SearchItem): number {
  const popularity = item.popularity ?? 0;
  if (popularity <= 0) return 0;
  if (item.reviewCount && item.reviewCount > 0)
    return Math.min(15, popularity * 2);
  return Math.min(10, Math.log1p(popularity) * 3);
}

export function scoreItem(
  item: SearchItem,
  query: string,
  tokens: string[],
  synonyms: Map<string, Set<string>>,
): number {
  let total = 0;
  for (const token of tokens) {
    const score = tokenScore(item, token, synonyms);
    if (score < 0) return -1; // every token must match somehow
    total += score;
  }
  if (normalizeFa(item.title).startsWith(query)) total += 25;
  if (item.type === "category") total += 5;
  return total + popularityBoost(item);
}

export function searchItems(
  index: SearchIndex,
  rawQuery: string,
  limit = 50,
): SearchItem[] {
  const query = normalizeFa(rawQuery);
  if (query.length < 2) return [];
  const tokens = query.split(" ");
  const synonyms = buildSynonymMap(index.synonyms ?? []);
  return index.items
    .map((item) => ({ item, s: scoreItem(item, query, tokens, synonyms) }))
    .filter((x) => x.s >= 0)
    .sort(
      (a, b) =>
        b.s - a.s || (b.item.popularity ?? 0) - (a.item.popularity ?? 0),
    )
    .slice(0, limit)
    .map((x) => x.item);
}

/**
 * Pre-typing suggestions from real data only: categories with the most
 * published content first. When no category has content yet, returns the
 * first categories and `popular` is false so the UI labels them honestly
 * as plain categories, not "popular".
 */
export function startCategories(
  index: SearchIndex,
  limit = 5,
): { items: SearchItem[]; popular: boolean } {
  const categories = index.items.filter((i) => i.type === "category");
  const withContent = categories
    .filter((i) => (i.popularity ?? 0) > 0)
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  if (withContent.length > 0)
    return { items: withContent.slice(0, limit), popular: true };
  return { items: categories.slice(0, limit), popular: false };
}

/**
 * Trending listings = highest real popularity (approved rating x review
 * volume). Empty until listings actually have approved reviews, so the
 * UI shows nothing rather than fake trending items.
 */
export function trendingItems(index: SearchIndex, limit = 4): SearchItem[] {
  return index.items
    .filter(
      (i) =>
        i.type !== "category" &&
        i.type !== "city" &&
        i.type !== "article" &&
        (i.reviewCount ?? 0) > 0 &&
        (i.popularity ?? 0) > 0,
    )
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, limit);
}

let indexPromise: Promise<SearchIndex> | null = null;
export function loadSearchIndex(): Promise<SearchIndex> {
  indexPromise ??= fetch("/search-index.json")
    .then((r) => {
      if (!r.ok) throw new Error("index");
      return r.json();
    })
    .then((d) => {
      const data = d as Partial<SearchIndex>;
      return {
        items: Array.isArray(data.items) ? data.items : [],
        synonyms: Array.isArray(data.synonyms) ? data.synonyms : [],
      };
    })
    .catch((error: unknown) => {
      // Do not cache a failure forever: the next focus/keystroke retries.
      indexPromise = null;
      throw error;
    });
  return indexPromise;
}
