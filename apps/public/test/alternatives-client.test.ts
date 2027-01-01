import { describe, expect, it } from "vitest";
import {
  filterAlternatives,
  normalizePersian,
  paginateAlternatives,
  sortAlternatives,
} from "../src/lib/alternatives-client";

const cards = [
  {
    name: "دیدار",
    search: "دیدار didar crm ایرانی جایگزین hubspot",
    updated: "2026-12-20",
  },
  { name: "حسابفا", search: "حسابفا quickbooks", updated: "2026-12-25" },
  {
    name: "آپ‌فلووی",
    search: "آپ‌فلووی appflowy متن‌باز جایگزین notion",
    updated: "2026-12-25",
  },
];

describe("alternatives search/sort/pagination", () => {
  it("normalizes Arabic yeh/kaf, آ, ZWNJ and digits like search-client", () => {
    expect(normalizePersian("ديدار")).toBe("دیدار");
    expect(normalizePersian("كاوه")).toBe("کاوه");
    expect(normalizePersian("آپ‌فلووی")).toBe("اپ فلووی");
    expect(normalizePersian("ابزار ۲")).toBe("ابزار 2");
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

  it("matches every token in any order, not one substring", () => {
    // Old substring filter found none of these.
    expect(
      filterAlternatives(cards, "hubspot دیدار").map((c) => c.name),
    ).toEqual(["دیدار"]);
    expect(
      filterAlternatives(cards, "جایگزین notion").map((c) => c.name),
    ).toEqual(["آپ‌فلووی"]);
    expect(
      filterAlternatives(cards, "اپ فلووی").map((c) => c.name),
    ).toEqual(["آپ‌فلووی"]);
    expect(
      filterAlternatives(cards, "متن باز").map((c) => c.name),
    ).toEqual(["آپ‌فلووی"]);
    expect(filterAlternatives(cards, "ایرانی crm").map((c) => c.name)).toEqual(
      ["دیدار"],
    );
    // Every token must match: one unknown token excludes the card.
    expect(filterAlternatives(cards, "hubspot ناموجود")).toEqual([]);
    expect(filterAlternatives(cards, "دیدار notion")).toEqual([]);
  });

  it("tolerates a one-letter typo like search-client", () => {
    expect(filterAlternatives(cards, "hubsppt").map((c) => c.name)).toEqual([
      "دیدار",
    ]);
    expect(filterAlternatives(cards, "حسابفب").map((c) => c.name)).toEqual([
      "حسابفا",
    ]);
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
