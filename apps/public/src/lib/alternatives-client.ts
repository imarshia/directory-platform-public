/**
 * Pure search/sort/pagination logic for the alternatives page.
 * There is no trustworthy popularity metric in the data model
 * (GitHub stars only exist for open-source tools and would bury
 * Iranian commercial products), so the honest default order is
 * most recently updated first, with Persian name as tiebreak.
 *
 * The toolbar filter matches like the hero//search/ box (search-client):
 * same Persian normalization, every query token must match, token order
 * does not matter, and bounded typo tolerance applies. It used to be a
 * single substring check, so «hubspot دیدار» or a ZWNJ/space swap found
 * nothing.
 */
import { normalizeFa, tokenMatchesText } from "./search-client";
export interface AlternativeCardData {
  name: string;
  search: string;
  updated: string;
}

export type AlternativeSortMode = "default" | "name";

/** Same normalization as search-client; kept as the local name. */
export const normalizePersian = normalizeFa;

export function filterAlternatives<T extends AlternativeCardData>(
  cards: T[],
  query: string,
): T[] {
  const tokens = normalizeFa(query).split(" ").filter(Boolean);
  if (!tokens.length) return [...cards];
  return cards.filter((card) => {
    const haystack = normalizeFa(card.search);
    return tokens.every((token) => tokenMatchesText(token, haystack));
  });
}

export function sortAlternatives<T extends AlternativeCardData>(
  cards: T[],
  mode: AlternativeSortMode,
): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, "fa");
  return [...cards].sort((a, b) => {
    if (mode === "name") return byName(a, b);
    const byDate = b.updated.localeCompare(a.updated);
    return byDate !== 0 ? byDate : byName(a, b);
  });
}

export function paginateAlternatives<T>(
  items: T[],
  page: number,
  perPage: number,
): { shown: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const safePage = Math.min(Math.max(1, page), pages);
  const start = (safePage - 1) * perPage;
  return { shown: items.slice(start, start + perPage), page: safePage, pages };
}
