import { describe, expect, it } from "vitest";
import { toolDetailMetaDefaults } from "../src/index";

describe("toolDetailMetaDefaults", () => {
  it("puts the replaced famous tool in the title for alternatives", () => {
    expect(
      toolDetailMetaDefaults({
        name: "Ollama",
        summary: "مدل‌های زبانی متن‌باز رو روی سیستم خودت اجرا می‌کنه.",
        replacesName: "ChatGPT",
        kindLabel: "متن‌باز",
      }),
    ).toEqual({
      metaTitle: "Ollama چیه؟ جایگزین متن‌باز ChatGPT | دایرکتوری",
      metaDescription:
        "مدل‌های زبانی متن‌باز رو روی سیستم خودت اجرا می‌کنه. Ollama جایگزین متن‌باز ChatGPT است؛ قابلیت‌ها و کاربردش را اینجا ببین.",
    });
  });

  it("labels Iranian alternatives without inventing a kind otherwise", () => {
    expect(
      toolDetailMetaDefaults({
        name: "دیدار",
        summary: "CRM ایرانی برای تیم‌های فروش",
        replacesName: "HubSpot",
        kindLabel: "ایرانی",
      }).metaTitle,
    ).toBe("دیدار چیه؟ جایگزین ایرانی HubSpot | دایرکتوری");
    expect(
      toolDetailMetaDefaults({
        name: "AppFlowy",
        summary: "An open source notes tool.",
        replacesName: "Notion",
      }).metaTitle,
    ).toBe("AppFlowy چیه؟ جایگزین Notion | دایرکتوری");
  });

  it("points famous tools at their alternatives page", () => {
    expect(
      toolDetailMetaDefaults({
        name: "Notion",
        summary: "A famous notes tool for teams.",
        hasAlternatives: true,
      }),
    ).toEqual({
      metaTitle: "Notion چیه؟ جایگزین‌هاش رو ببین | دایرکتوری",
      metaDescription:
        "A famous notes tool for teams. جایگزین‌های بررسی‌شده Notion را اینجا ببین.",
    });
  });

  it("keeps the plain default when there is no relation", () => {
    expect(
      toolDetailMetaDefaults({ name: "Penpot", summary: "ابزار طراحی" }),
    ).toEqual({
      metaTitle: "Penpot | دایرکتوری",
      metaDescription: "ابزار طراحی",
    });
  });
});
