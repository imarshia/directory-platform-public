import { describe, expect, it } from "vitest";
import { searchItems, trendingItems } from "../src/lib/search-client";
import {
  buildSearchIndex,
  type SearchIndexSource,
} from "../src/lib/search-index";

const listing = (over: Record<string, unknown>) => ({
  id: "x",
  name: "ابزار",
  slug: "tool",
  summary: "توضیح کوتاه ابزار برای جستجو",
  categoryId: null,
  cityId: null,
  status: "published",
  attributes: {},
  type: "tool",
  ...over,
});

const source = {
  categories: [
    {
      id: "cat-tools",
      parentId: null,
      listingType: "tool",
      name: "ابزارها",
      slug: "tools",
      description: "",
      status: "published",
    },
    {
      id: "cat-crm",
      parentId: "cat-tools",
      listingType: null,
      name: "مدیریت ارتباط با مشتری",
      slug: "crm",
      description: "ابزارهای CRM",
      status: "published",
    },
    {
      id: "cat-draft",
      parentId: null,
      listingType: null,
      name: "دسته پیش‌نویس",
      slug: "draft-cat",
      description: "",
      status: "draft",
    },
  ],
  cities: [
    {
      id: "city-bojnurd",
      province: "خراسان شمالی",
      name: "بجنورد",
      slug: "bojnurd",
      description: "",
      status: "published",
    },
    {
      id: "city-draft",
      province: "تهران",
      name: "شهر پیش‌نویس",
      slug: "draft-city",
      description: "",
      status: "draft",
    },
  ],
  listings: [
    listing({
      id: "tool-hubspot",
      name: "HubSpot",
      slug: "hubspot",
      summary: "پلتفرم CRM خارجی",
      categoryId: "cat-crm",
    }),
    listing({
      id: "tool-didar",
      name: "دیدار",
      slug: "didar",
      summary: "CRM ایرانی برای تیم فروش",
      categoryId: "cat-crm",
      attributes: { kind: "ir", category: "CRM" },
    }),
    listing({
      id: "tool-appflowy",
      name: "آپ‌فلووی",
      slug: "appflowy",
      summary: "جایگزین متن‌باز نوشن",
    }),
    listing({
      id: "biz-cafe",
      name: "کافه آفتاب",
      slug: "cafe-aftab",
      summary: "قهوه تخصصی",
      type: "business",
      cityId: "city-bojnurd",
    }),
    listing({
      id: "tool-draft",
      name: "ابزار پیش‌نویس",
      slug: "draft-tool",
      status: "draft",
    }),
  ],
  articles: [
    {
      id: "art-1",
      title: "بهترین CRM ایرانی",
      slug: "best-iranian-crm",
      excerpt: "مقایسه CRMهای ایرانی",
      categoryId: "cat-crm",
      categoryIds: ["cat-crm"],
      status: "published",
    },
    {
      id: "art-draft",
      title: "مقاله پیش‌نویس",
      slug: "draft-article",
      excerpt: "نباید دیده شود",
      categoryId: null,
      categoryIds: [],
      status: "draft",
    },
  ],
  toolAlternatives: [
    {
      toolId: "tool-hubspot",
      alternativeToolId: "tool-didar",
      status: "published",
    },
    // Draft relation must not create keywords.
    {
      toolId: "tool-hubspot",
      alternativeToolId: "tool-appflowy",
      status: "draft",
    },
    // Relation to a draft tool must not leak its name either.
    {
      toolId: "tool-draft",
      alternativeToolId: "tool-didar",
      status: "published",
    },
  ],
  toolProfiles: [
    {
      listingId: "tool-appflowy",
      isOpenSource: true,
      originCountry: null,
    },
  ],
  reviewAggregates: [
    { listingId: "tool-didar", averageRating: 4.5, reviewCount: 20 },
    { listingId: "biz-cafe", averageRating: 4.8, reviewCount: 40 },
  ],
  searchSynonyms: [{ term: "کافه", synonyms: ["قهوه‌خانه"] }],
} as unknown as SearchIndexSource;

const index = buildSearchIndex(source);
const byTitle = (title: string) => index.items.find((i) => i.title === title);

describe("buildSearchIndex", () => {
  it("indexes published listings/tools, cities, categories and articles only", () => {
    const titles = index.items.map((i) => i.title);
    expect(titles).toContain("دیدار");
    expect(titles).toContain("HubSpot");
    expect(titles).toContain("کافه آفتاب");
    expect(titles).toContain("بجنورد");
    expect(titles).not.toContain("ابزار پیش‌نویس");
    expect(titles).not.toContain("مقاله پیش‌نویس");
    expect(titles).not.toContain("دسته پیش‌نویس");
    expect(titles).not.toContain("شهر پیش‌نویس");
    expect(byTitle("دیدار")?.url).toBe("/tools/didar/");
    expect(byTitle("دیدار")?.type).toBe("tool");
    expect(byTitle("کافه آفتاب")?.url).toBe("/businesses/cafe-aftab/");
    expect(byTitle("کافه آفتاب")?.city).toBe("بجنورد");
    expect(byTitle("بجنورد")?.url).toBe("/cities/bojnurd/");
    expect(byTitle("ابزارها")?.url).toBe("/tools/");
  });

  it("carries real rating/reviewCount and popularity, null when unrated", () => {
    const didar = byTitle("دیدار")!;
    expect(didar.rating).toBe(4.5);
    expect(didar.reviewCount).toBe(20);
    expect(didar.popularity).toBeCloseTo(4.5 * Math.log1p(20));
    const hubspot = byTitle("HubSpot")!;
    expect(hubspot.rating).toBeNull();
    expect(hubspot.reviewCount).toBe(0);
    expect(hubspot.popularity).toBe(0);
    expect(trendingItems(index).map((i) => i.title)).toEqual([
      "کافه آفتاب",
      "دیدار",
    ]);
  });

  it("category popularity counts listings and articles, rolled to parent", () => {
    // cat-crm: HubSpot + دیدار + 1 article = 3; parent cat-tools rolls up.
    expect(byTitle("مدیریت ارتباط با مشتری")?.popularity).toBe(3);
    expect(byTitle("ابزارها")?.popularity).toBe(3);
    expect(byTitle("بجنورد")?.popularity).toBe(1);
  });

  it("alternative names are searchable in both directions", () => {
    const didar = byTitle("دیدار")!;
    expect(didar.alternativeOf).toBe("HubSpot");
    expect(didar.keywords).toContain("جایگزین HubSpot");
    expect(byTitle("HubSpot")?.keywords).toContain("دیدار");
    // Draft relation: آپ‌فلووی must not claim HubSpot.
    expect(byTitle("آپ‌فلووی")?.alternativeOf).toBeUndefined();
    expect(byTitle("آپ‌فلووی")?.keywords).not.toContain("HubSpot");
    expect(byTitle("آپ‌فلووی")?.keywords).toContain("متن‌باز");
    expect(didar.keywords).toContain("ایرانی");
  });

  it("hero//search/ queries find tools by famous name, slug and جایگزین", () => {
    const hubspot = searchItems(index, "hubspot").map((i) => i.title);
    expect(hubspot[0]).toBe("HubSpot");
    expect(hubspot).toContain("دیدار");

    const alternative = searchItems(index, "جایگزین hubspot").map(
      (i) => i.title,
    );
    expect(alternative).toContain("دیدار");
    expect(alternative).not.toContain("HubSpot");

    expect(searchItems(index, "didar").map((i) => i.title)).toContain("دیدار");
    expect(searchItems(index, "ديدار").map((i) => i.title)).toContain("دیدار");
    expect(searchItems(index, "اپ فلووی").map((i) => i.title)).toContain(
      "آپ‌فلووی",
    );
    expect(searchItems(index, "متن‌باز").map((i) => i.title)).toContain(
      "آپ‌فلووی",
    );
    expect(searchItems(index, "ابزار پیش‌نویس")).toEqual([]);
  });

  it("passes synonyms through", () => {
    expect(index.synonyms).toEqual([{ term: "کافه", synonyms: ["قهوه‌خانه"] }]);
    expect(searchItems(index, "قهوه‌خانه").map((i) => i.title)).toContain(
      "کافه آفتاب",
    );
  });
});
