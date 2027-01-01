import { describe, expect, it, vi } from "vitest";
import {
  loadSearchIndex,
  normalizeFa,
  searchItems,
  startCategories,
  trendingItems,
  type SearchIndex,
} from "../src/lib/search-client";

const index: SearchIndex = {
  synonyms: [
    { term: "کافه", synonyms: ["قهوه‌خانه", "کافی‌شاپ"] },
    { term: "پزشک", synonyms: ["دکتر"] },
  ],
  items: [
    {
      title: "کافه آفتاب",
      summary: "قهوه تخصصی",
      url: "/businesses/cafe-aftab/",
      type: "business",
      category: "کافه",
      city: "بجنورد",
      rating: 4.8,
      reviewCount: 40,
      popularity: 4.8 * Math.log1p(40),
    },
    {
      title: "کافه ماه",
      summary: "فضای دنج",
      url: "/businesses/cafe-mah/",
      type: "business",
      category: "کافه",
      city: "بجنورد",
      rating: null,
      reviewCount: 0,
      popularity: 0,
    },
    {
      title: "کلینیک سلامت",
      summary: "پزشک عمومی",
      url: "/businesses/clinic/",
      type: "business",
      category: "سلامت",
      city: "بجنورد",
      rating: 5,
      reviewCount: 2,
      popularity: 5 * Math.log1p(2),
    },
    {
      title: "کافه",
      summary: "",
      url: "/categories/cafe/",
      type: "category",
      category: "غذا",
      city: "",
      rating: null,
      reviewCount: 0,
      popularity: 12,
    },
    {
      title: "ابزارها",
      summary: "",
      url: "/categories/tools/",
      type: "category",
      category: "",
      city: "",
      rating: null,
      reviewCount: 0,
      popularity: 3,
    },
  ],
};

describe("search synonyms", () => {
  it("finds کافه results when searching قهوه‌خانه", () => {
    const titles = searchItems(index, "قهوه‌خانه").map((i) => i.title);
    expect(titles).toContain("کافه آفتاب");
    expect(titles).toContain("کافه");
  });

  it("finds پزشک content when searching دکتر", () => {
    const titles = searchItems(index, "دکتر").map((i) => i.title);
    expect(titles).toContain("کلینیک سلامت");
  });

  it("direct match still beats synonym-only match", () => {
    const results = searchItems(index, "کافه");
    expect(results[0]?.title).toBe("کافه");
  });
});

describe("popularity ranking", () => {
  it("ranks the rated cafe above the unrated one for the same query", () => {
    const titles = searchItems(index, "کافه بجنورد").map((i) => i.title);
    expect(titles.indexOf("کافه آفتاب")).toBeLessThan(
      titles.indexOf("کافه ماه"),
    );
  });

  it("trending only includes listings with real approved reviews", () => {
    const titles = trendingItems(index).map((i) => i.title);
    expect(titles).toEqual(["کافه آفتاب", "کلینیک سلامت"]);
  });

  it("start categories sort by real published-content count", () => {
    const start = startCategories(index);
    expect(start.popular).toBe(true);
    expect(start.items[0]?.title).toBe("کافه");
  });

  it("labels categories honestly when none has content yet", () => {
    const empty: SearchIndex = {
      synonyms: [],
      items: index.items.map((i) => ({ ...i, popularity: 0, reviewCount: 0 })),
    };
    expect(startCategories(empty).popular).toBe(false);
    expect(trendingItems(empty)).toEqual([]);
  });
});

describe("normalizeFa", () => {
  it("folds Arabic letters, آ, digits, diacritics and punctuation", () => {
    expect(normalizeFa("ديدار كاوه")).toBe("دیدار کاوه");
    expect(normalizeFa("آپ‌فلووی")).toBe("اپ فلووی");
    expect(normalizeFa("ابزار ۲ و ٣")).toBe("ابزار 2 و 3");
    expect(normalizeFa("کَافه")).toBe("کافه");
    expect(normalizeFa("app-flowy, CRM!")).toBe("app flowy crm");
    expect(normalizeFa("نرم‌افزار")).toBe(normalizeFa("نرم افزار"));
  });

  it("matches keywords and multi-token queries in any order", () => {
    const withKeywords: SearchIndex = {
      synonyms: [],
      items: [
        {
          title: "دیدار",
          summary: "CRM ایرانی",
          url: "/tools/didar/",
          type: "tool",
          category: "CRM",
          city: "",
          keywords: "didar جایگزین HubSpot",
          alternativeOf: "HubSpot",
          rating: 4.5,
          reviewCount: 20,
          popularity: 4.5 * Math.log1p(20),
        },
      ],
    };
    expect(searchItems(withKeywords, "hubspot دیدار")).toHaveLength(1);
    expect(searchItems(withKeywords, "دیدار hubspot")).toHaveLength(1);
    expect(searchItems(withKeywords, "hubspot ناموجود")).toEqual([]);
  });
});

describe("loadSearchIndex", () => {
  it("does not cache a failed fetch; the next call retries", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [], synonyms: [] }),
      });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(loadSearchIndex()).rejects.toThrow("offline");
      await expect(loadSearchIndex()).resolves.toEqual({
        items: [],
        synonyms: [],
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
