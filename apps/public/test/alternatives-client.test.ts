import { describe, expect, it } from "vitest";
import {
  filterAlternatives,
  normalizePersian,
  paginateAlternatives,
  sortAlternatives,
} from "../src/lib/alternatives-client";

const cards = [
  { name: "دیدار", search: "دیدار hubspot crm", updated: "2026-12-20" },
  { name: "حسابفا", search: "حسابفا quickbooks", updated: "2026-12-25" },
  { name: "آپ‌فلووی", search: "appflowy notion", updated: "2026-12-25" },
];

describe("alternatives search/sort/pagination", () => {
  it("normalizes Arabic yeh/kaf and ZWNJ", () => {
    expect(normalizePersian("ديدار")).toBe("دیدار");
    expect(normalizePersian("كاوه")).toBe("کاوه");
    expect(normalizePersian("آپ‌فلووی")).toBe("آپ فلووی");
  });

  it("finds cards by replaced tool name and Arabic-script query", () => {
    expect(filterAlternatives(cards, "hubspot").map((c) => c.name)).toEqual([
      "دیدار",
    ]);
    expect(filterAlternatives(cards, "ديدار").map((c) => c.name)).toEqual([
      "دیدار",
    ]);
    expect(filterAlternatives(cards, "")).toHaveLength(3);
  });

  it("default sort is newest first with deterministic name tiebreak", () => {
    const sorted = sortAlternatives(cards, "default").map((c) => c.name);
    expect(sorted[2]).toBe("دیدار");
    expect(sorted.slice(0, 2)).toEqual(
      [...sorted.slice(0, 2)].sort((a, b) => a.localeCompare(b, "fa")),
    );
  });

  it("name sort uses Persian collation", () => {
    const sorted = sortAlternatives(cards, "name").map((c) => c.name);
    expect(sorted).toEqual(
      [...cards.map((c) => c.name)].sort((a, b) => a.localeCompare(b, "fa")),
    );
  });

  it("search + sort + pagination compose and clamp page", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      name: `ابزار ${i}`,
      search: `ابزار tool ${i}`,
      updated: `2026-12-${String((i % 28) + 1).padStart(2, "0")}`,
    }));
    const filtered = sortAlternatives(filterAlternatives(many, "ابزار"), "default");
    const page3 = paginateAlternatives(filtered, 3, 15);
    expect(page3.pages).toBe(3);
    expect(page3.shown).toHaveLength(10);
    expect(paginateAlternatives(filtered, 99, 15).page).toBe(3);
    expect(paginateAlternatives([], 5, 15)).toEqual({
      shown: [],
      page: 1,
      pages: 1,
    });
  });
});
