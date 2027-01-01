import { describe, expect, it } from "vitest";
import {
  listingInputSchema,
  listingPath,
  publicContentSnapshotSchema,
  sanitizeArticleHtml,
  slugify,
  uniqueSlug,
} from "../src/index";

describe("slugify", () => {
  it("creates clean Latin slugs", () => {
    expect(slugify("  Best Cafe in Bojnurd! ")).toBe("best-cafe-in-bojnurd");
  });
});

describe("uniqueSlug", () => {
  it("appends the first free number", () => {
    expect(uniqueSlug("test-article", [])).toBe("test-article");
    expect(uniqueSlug("test-article", ["test-article"])).toBe("test-article-2");
    expect(uniqueSlug("test-article", ["test-article", "test-article-2", "test-article-4"])).toBe("test-article-3");
  });
});

describe("listing input", () => {
  it("accepts a valid business listing", () => {
    const parsed = listingInputSchema.parse({
      type: "business",
      name: "نمونه",
      slug: "sample-business",
      summary: "توضیح کوتاه و کافی برای این کسب‌وکار نمونه.",
    });
    expect(parsed.status).toBe("draft");
    expect(listingPath({ type: "business", slug: parsed.slug })).toBe(
      "/businesses/sample-business/",
    );
  });

  it("rejects invalid slugs", () => {
    expect(() =>
      listingInputSchema.parse({
        type: "tool",
        name: "ابزار",
        slug: "Invalid Slug",
        summary: "توضیح کوتاه و کافی برای این ابزار نمونه.",
      }),
    ).toThrow();
  });
});

describe("public snapshot", () => {
  it("accepts an empty snapshot", () => {
    const parsed = publicContentSnapshotSchema.parse({
      schemaVersion: 1,
      generatedAt: "2026-12-20T00:00:00.000Z",
      categories: [],
      cities: [],
      listings: [],
      articles: [],
      media: [],
    });
    expect(parsed.listings).toHaveLength(0);
  });
});

import { redirectInputSchema } from "../src/index";

describe("redirect validation", () => {
  it("accepts site paths and https destinations with all status codes", () => {
    for (const statusCode of [301, 302, 307, 308] as const) {
      expect(
        redirectInputSchema.safeParse({
          fromPath: "/old/",
          toPath: "/new/",
          statusCode,
        }).success,
      ).toBe(true);
    }
    expect(
      redirectInputSchema.safeParse({
        fromPath: "/old/",
        toPath: "https://example.com/new/",
        statusCode: 301,
      }).success,
    ).toBe(true);
  });

  it("rejects newline and control-character injection", () => {
    for (const toPath of [
      "/new/\n/evil/ /x/ 301",
      "/new/ /x/",
      "javascript:alert(1)",
    ]) {
      expect(
        redirectInputSchema.safeParse({
          fromPath: "/old/",
          toPath,
          statusCode: 301,
        }).success,
      ).toBe(false);
    }
  });
});

import { isValidRedirectDestination, renderMarkdown } from "../src/index";

describe("redirect destination edge cases", () => {
  it("accepts site paths and well-formed https URLs", () => {
    for (const value of [
      "/new-path/",
      "/",
      "https://example.com/new/?a=1",
      "https://sub.example.co.ir/path",
    ]) {
      expect(isValidRedirectDestination(value)).toBe(true);
    }
  });

  it("rejects malformed URLs, bad protocols and injection", () => {
    for (const value of [
      "https://",
      "https:///path",
      "http://example.com/",
      "ftp://example.com/",
      "javascript:alert(1)",
      "data:text/html,hi",
      "//example.com/path",
      "https://user:pass@example.com/",
      "/new/\t/evil/",
      "/new/\u0000/evil/",
      "https://exa mple.com/",
      "not a url",
      "",
    ]) {
      expect(isValidRedirectDestination(value)).toBe(false);
    }
  });
});

describe("safe markdown renderer", () => {
  it("renders headings, emphasis, https links and lists", () => {
    const html = renderMarkdown(
      "# عنوان\n\nمتن **مهم** و *کج* و [پیوند](https://example.com/)\n\n- یک\n- دو",
    );
    expect(html).toContain("<h2>عنوان</h2>");
    expect(html).toContain("<strong>مهم</strong>");
    expect(html).toContain("<em>کج</em>");
    expect(html).toContain('href="https://example.com/"');
    expect(html).toContain("<li>یک</li>");
  });

  it("escapes raw HTML and rejects non-https links", () => {
    const html = renderMarkdown(
      "<script>alert(1)</script>\n\n[x](javascript:alert(1))",
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain('href="javascript:');
  });
});

import { mediaSchema } from "../src/index";

describe("media storage key", () => {
  const base = {
    id: "med_1",
    filename: "med_1.png",
    mimeType: "image/png",
    sizeBytes: 10,
    altText: null,
    createdAt: "2026-12-21T00:00:00.000Z",
  };
  it("accepts provider-neutral storageKey", () => {
    expect(
      mediaSchema.parse({ ...base, storageKey: "media/med_1.png" })
        .storageKey,
    ).toBe("media/med_1.png");
  });
  it("accepts legacy r2Key from older snapshots", () => {
    expect(
      mediaSchema.parse({ ...base, r2Key: "media/med_1.png" }).storageKey,
    ).toBe("media/med_1.png");
  });
});

describe("security input validation", () => {
  const base = {
    type: "business" as const,
    name: "نمونه",
    slug: "sample-business",
    summary: "توضیح کوتاه و کافی برای این کسب‌وکار نمونه.",
  };

  it("rejects mass assignment of unknown fields", () => {
    expect(
      listingInputSchema.safeParse({ ...base, role: "admin" }).success,
    ).toBe(false);
  });

  it("rejects non-https and credential-bearing URLs", () => {
    for (const websiteUrl of [
      "javascript:alert(1)",
      "http://example.com/",
      "data:text/html,hi",
      "https://user:pass@example.com/",
    ]) {
      expect(
        listingInputSchema.safeParse({ ...base, websiteUrl }).success,
      ).toBe(false);
    }
    expect(
      listingInputSchema.safeParse({
        ...base,
        websiteUrl: "https://example.com/",
      }).success,
    ).toBe(true);
  });

  it("bounds listing attributes", () => {
    expect(
      listingInputSchema.safeParse({
        ...base,
        attributes: { nested: { deep: true } },
      }).success,
    ).toBe(false);
    // Long-form tool description is the only oversized attribute allowed.
    expect(
      listingInputSchema.safeParse({
        ...base,
        attributes: { longDescription: "م".repeat(3000) },
      }).success,
    ).toBe(true);
    expect(
      listingInputSchema.safeParse({
        ...base,
        attributes: { summary2: "م".repeat(501) },
      }).success,
    ).toBe(false);
    expect(
      listingInputSchema.safeParse({
        ...base,
        attributes: { longDescription: "م".repeat(30001) },
      }).success,
    ).toBe(false);
  });

  it("renders markdown without stored XSS", () => {
    const html = renderMarkdown(
      '<script>alert(1)</script> [x](javascript:alert(1)) [ok](https://example.com/?a=1&b=2)',
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("href=\"javascript:");
    expect(html).toContain('rel="noopener noreferrer"');
  });
});

describe("sanitizeArticleHtml", () => {
  it("keeps designed blocks, classes and safe styles", () => {
    const out = sanitizeArticleHtml(
      '<div class="card" style="color:#111;background:#fff;position:fixed"><h2>عنوان</h2><p>متن <strong>مهم</strong></p></div>',
    );
    expect(out).toContain('class="card"');
    expect(out).toContain("color:#111");
    expect(out).not.toContain("position");
    expect(out).toContain("<h2>عنوان</h2>");
  });
  it("strips script, iframe, handlers and unsafe URLs", () => {
    const out = sanitizeArticleHtml(
      '<script>alert(1)</script><iframe src="https://evil.example"></iframe><p onclick="x()">سلام</p><a href="javascript:alert(1)">لینک</a><img src="x" onerror="x()"><a href="https://example.com">خوب</a>',
    );
    expect(out).not.toContain("script");
    expect(out).not.toContain("iframe");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("onerror");
    expect(out).toContain('rel="noopener noreferrer"');
  });
  it("scopes style elements and drops url() styles, closes open tags", () => {
    const out = sanitizeArticleHtml(
      '<style>.card{color:red;position:fixed;background:url(https://evil.example/x)}body{margin:0}@media(max-width:600px){.card{font-size:14px}}</style><div class="card" style="margin-top:40px;background:url(https://evil.example/x)">متن',
    );
    expect(out).toContain(".article-body .card{color:red}");
    expect(out).toContain(".article-body{margin:0}");
    expect(out).toContain("@media(max-width:600px){.article-body .card{font-size:14px}}");
    expect(out).toContain("margin-top:40px");
    expect(out).not.toContain("position:fixed");
    expect(out).not.toContain("url(");
    expect(out.endsWith("</div>")).toBe(true);
  });
  it("keeps tables, alignment, colors and link rel choices", () => {
    const out = sanitizeArticleHtml(
      '<p style="text-align:justify">متن <span style="color:#c2410c">رنگی</span> <mark style="background-color:#fff3a3">هایلایت</mark></p>' +
      '<table><thead><tr><th colspan="2">سربرگ</th></tr></thead><tbody><tr><td align="center">۱</td><td>۲</td></tr></tbody></table>' +
      '<a href="https://example.com" target="_blank" rel="nofollow">نوفالو</a>' +
      '<a href="https://example.com" rel="sponsored evil">تبلیغ</a>' +
      '<img src="/media/med_x.png" alt="عکس">',
    );
    expect(out).toContain("text-align:justify");
    expect(out).toContain("color:#c2410c");
    expect(out).toContain("<table>");
    expect(out).toContain('colspan="2"');
    expect(out).toContain('align="center"');
    expect(out).toContain('rel="nofollow noopener noreferrer"');
    expect(out).toContain('rel="sponsored noopener noreferrer"');
    expect(out).not.toContain("evil");
    expect(out).toContain('src="/media/med_x.png"');
  });
  it("normalizes Vazirmatn to the loaded variable font", () => {
    expect(sanitizeArticleHtml('<p style="font-family:Vazirmatn,Tahoma,sans-serif !important;background:#f9f9f9">متن</p>')).toContain("font-family:'Vazirmatn Variable',Tahoma,sans-serif !important");
  });
  it("void drop tags do not swallow following content", () => {
    expect(sanitizeArticleHtml("<p>a</p><input><p>b</p>")).toBe("<p>a</p><p>b</p>");
  });
  it("out of range entities do not throw", () => {
    expect(() => sanitizeArticleHtml("<p>&#999999999;</p>")).not.toThrow();
  });
});

import {
  articleCommentInputSchema,
  articleCommentModerationSchema,
} from "../src/index";

describe("article comment schemas", () => {
  it("accepts a valid submission and rejects bad rating or missing captcha", () => {
    const valid = {
      name: "سارا",
      rating: 5,
      body: "مقاله خیلی خوبی بود",
      captchaToken: "token",
      captchaAnswer: 12,
    };
    expect(articleCommentInputSchema.safeParse(valid).success).toBe(true);
    expect(
      articleCommentInputSchema.safeParse({ ...valid, rating: 6 }).success,
    ).toBe(false);
    const { captchaToken: _omitted, ...withoutCaptcha } = valid;
    expect(articleCommentInputSchema.safeParse(withoutCaptcha).success).toBe(
      false,
    );
    expect(
      articleCommentInputSchema.safeParse({ ...valid, status: "approved" })
        .success,
    ).toBe(false);
    // Public form shape: displayName plus a string answer, Persian digits ok.
    const { name: _name, ...rest } = valid;
    const parsed = articleCommentInputSchema.parse({
      ...rest,
      displayName: "سارا",
      captchaAnswer: "۱۲",
    });
    expect(parsed.displayName).toBe("سارا");
    expect(parsed.captchaAnswer).toBe(12);
    expect(
      articleCommentInputSchema.safeParse({ ...rest, captchaAnswer: "abc" })
        .success,
    ).toBe(false);
  });

  it("moderation requires status or reply, and allows clearing the reply", () => {
    expect(articleCommentModerationSchema.safeParse({}).success).toBe(false);
    expect(
      articleCommentModerationSchema.safeParse({ status: "approved" }).success,
    ).toBe(true);
    expect(
      articleCommentModerationSchema.safeParse({ adminReply: null }).success,
    ).toBe(true);
    expect(
      articleCommentModerationSchema.safeParse({
        status: "approved",
        adminReply: "ممنون از نظرتون",
      }).success,
    ).toBe(true);
  });

  it("snapshot defaults article comments and parses exported comments", () => {
    const base = {
      schemaVersion: 1,
      generatedAt: "2026-12-24T00:00:00.000Z",
      categories: [],
      cities: [],
      listings: [],
      articles: [],
      media: [],
    };
    const legacy = publicContentSnapshotSchema.parse(base);
    expect(legacy.articleComments).toEqual([]);
    expect(legacy.articleCommentAggregates).toEqual([]);
    const parsed = publicContentSnapshotSchema.parse({
      ...base,
      articleComments: [
        {
          id: "cmt_1",
          articleId: "art_1",
          displayName: "سارا",
          authorImage: null,
          rating: 5,
          body: "عالی بود",
          status: "approved",
          adminReply: "ممنون",
          replyAt: "2026-12-24T01:00:00.000Z",
          createdAt: "2026-12-24T00:00:00.000Z",
          updatedAt: "2026-12-24T01:00:00.000Z",
        },
      ],
      articleCommentAggregates: [
        { articleId: "art_1", averageRating: 5, commentCount: 1 },
      ],
    });
    expect(parsed.articleComments[0]?.adminReply).toBe("ممنون");
    expect(parsed.articleCommentAggregates[0]?.commentCount).toBe(1);
  });
});
