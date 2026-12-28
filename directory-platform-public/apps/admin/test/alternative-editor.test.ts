import { describe, expect, it } from "vitest";
import {
  emptyAlternativeForm,
  validateAlternativeForm,
} from "../src/alternative-editor";

describe("alt editor", () => {
  it("validates empty form", () => {
    expect(validateAlternativeForm(emptyAlternativeForm)).toContain("نام");
  });
});

import {
  buildListingBody,
  buildProfileBody,
  formFromRow,
} from "../src/alternative-editor";
import type { Row } from "../src/lib/api";

const row = {
  id: "lst_1",
  type: "tool",
  name: "Ollama",
  slug: "ollama",
  summary: "اجرای مدل‌های هوش مصنوعی روی کامپیوتر خودت",
  description: "توضیح کوتاه",
  categoryId: null,
  status: "published",
  coverMediaId: "med_logo",
  websiteUrl: null,
  attributes: {
    kind: "oss",
    isAi: "true",
    longDescription: "پاراگراف اول\n\nپاراگراف دوم",
    features: "نصب آسان، آفلاین",
    screenshotMediaId: "med_shot",
    githubStars: "191522",
  },
  metaTitle: null,
  metaDescription: null,
  noindex: false,
  sourceType: "research",
} as Row;

describe("form mapping", () => {
  it("loads texts, images and flags", () => {
    const form = formFromRow(row, null, null);
    expect(form.longDescription).toContain("پاراگراف دوم");
    expect(form.features).toBe("نصب آسان\nآفلاین");
    expect(form.screenshotMediaId).toBe("med_shot");
    expect(form.isAi).toBe(true);
  });

  it("preserves unknown attributes, removes cleared ones", () => {
    const form = formFromRow(row, null, null);
    form.screenshotMediaId = "";
    form.isAi = false;
    form.longDescription = "متن تازه";
    const attrs = buildListingBody(row, form).attributes as Record<
      string,
      unknown
    >;
    expect(attrs.githubStars).toBe("191522");
    expect(attrs.longDescription).toBe("متن تازه");
    expect(attrs.screenshotMediaId).toBeUndefined();
    expect(attrs.isAi).toBeUndefined();
  });

  it("validates slug and relation reason", () => {
    const form = formFromRow(row, null, null);
    expect(validateAlternativeForm(form)).toBeNull();
    form.slug = "اسلاگ فارسی";
    expect(validateAlternativeForm(form)).toContain("اسلاگ");
    form.slug = "ollama";
    form.famousToolId = "lst_famous";
    expect(validateAlternativeForm(form)).toContain("دلیل جایگزینی");
  });

  it("keeps unshown profile fields", () => {
    const profile = {
      listingId: "lst_1",
      documentationUrl: null,
      pricingModel: "free" as const,
      pricingUrl: null,
      pricingNotes: "یادداشت",
      pricingVerifiedAt: null,
      isOpenSource: true,
      license: "MIT",
      repositoryUrl: null,
      selfHosting: true,
      deploymentModel: "local",
      platforms: ["macOS"],
      languages: [],
      apiAvailable: true,
      originCountry: null,
      iranAvailability: "available" as const,
      persianSupport: null,
      paymentAccessibility: null,
      registrationLimitations: null,
      regionalRestrictions: null,
      iranNotes: null,
      iranVerifiedAt: null,
      verificationStatus: "verified" as const,
      lastVerifiedAt: null,
      verificationNotes: null,
      createdAt: "2026-12-27T00:00:00Z",
      updatedAt: "2026-12-27T00:00:00Z",
    };
    const form = formFromRow(row, profile, null);
    form.license = "Apache-2.0";
    const body = buildProfileBody(profile, form);
    expect(body.license).toBe("Apache-2.0");
    expect(body.platforms).toEqual(["macOS"]);
    expect(body.verificationStatus).toBe("verified");
  });
});

import { longTextToHtml } from "../src/alternative-editor";
describe("longTextToHtml", () => {
  it("converts legacy markup and passes HTML through", () => {
    expect(longTextToHtml("سلام **دنیا**\n\n## تیتر\n\n- یک\n- دو")).toBe("<p>سلام <strong>دنیا</strong></p><h3>تیتر</h3><ul><li>یک</li><li>دو</li></ul>");
    expect(longTextToHtml("<p>آماده</p>")).toBe("<p>آماده</p>");
    expect(longTextToHtml("")).toBe("");
  });
});
