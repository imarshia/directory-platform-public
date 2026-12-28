import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  STATIC_SITE_PAGES,
  listingPath,
  toolDetailMetaDefaults,
  pageSeoOverrideInputSchema,
  type PageSeoOverride,
  type SitePage,
} from "@directory/shared";
import {
  mapArticle,
  mapCategory,
  mapCity,
  mapListing,
} from "./db";
import type { AppBindings, Env } from "./env";
import { nowIso } from "./security";

type Row = Record<string, unknown>;
const SITE = "https://arshiasdrl.ir";
const ARTICLES_PER_PAGE = 12;

const err = (
  c: Context<AppBindings>,
  status: number,
  error: string,
  message: string,
) => c.json({ error, message }, status as 400);

export function mapPageSeoOverride(row: Row): PageSeoOverride {
  const text = (key: string) =>
    row[key] === null || row[key] === undefined ? null : String(row[key]);
  return {
    path: String(row.path),
    metaTitle: text("meta_title"),
    metaDescription: text("meta_description"),
    canonicalUrl: text("canonical_url"),
    ogTitle: text("og_title"),
    ogDescription: text("og_description"),
    ogImage: text("og_image"),
    noindex:
      row.noindex === null || row.noindex === undefined
        ? null
        : Number(row.noindex) === 1,
    updatedAt: String(row.updated_at),
  };
}

/** Tolerant of a pre-0015 database so publish cannot break early. */
export async function loadPageSeoOverrides(
  env: Env,
): Promise<PageSeoOverride[]> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM page_seo_overrides ORDER BY path ASC",
  )
    .all<Row>()
    .catch((error: unknown) => {
      if (
        error instanceof Error &&
        /no such table:?\s*page_seo_overrides\b/i.test(error.message)
      )
        return { results: [] as Row[] };
      throw error;
    });
  return results.map(mapPageSeoOverride);
}

const abs = (pathOrUrl: string) =>
  pathOrUrl.startsWith("http") ? pathOrUrl : `${SITE}${pathOrUrl}`;

/**
 * Every public page, derived from the static registry plus live
 * content, so new articles, categories and listings appear in the
 * panel without code changes. Defaults mirror what the public
 * templates render today.
 */
export async function buildSitePageInventory(env: Env): Promise<SitePage[]> {
  const [
    categories,
    cities,
    articles,
    listings,
    altTools,
    overrides,
    altRelations,
    toolProfiles,
  ] = await Promise.all([
    env.DB.prepare(
      "SELECT * FROM categories ORDER BY sort_order ASC, name ASC",
    ).all<Row>(),
    env.DB.prepare(
      "SELECT * FROM cities ORDER BY province ASC, name ASC",
    ).all<Row>(),
    env.DB.prepare(
      "SELECT * FROM articles ORDER BY published_at DESC, created_at DESC",
    ).all<Row>(),
    env.DB.prepare(
      "SELECT * FROM listings ORDER BY type ASC, name ASC",
    ).all<Row>(),
    env.DB.prepare(
      `SELECT DISTINCT t.* FROM listings t
       JOIN tool_alternatives a ON a.tool_id = t.id
       JOIN listings x ON x.id = a.alternative_tool_id
       WHERE a.status='published' AND t.status='published'
         AND x.status='published' AND t.type='tool' AND x.type='tool'
       ORDER BY t.name ASC`,
    )
      .all<Row>()
      .catch(() => ({ results: [] as Row[] })),
    loadPageSeoOverrides(env),
    env.DB.prepare(
      `SELECT a.tool_id, a.alternative_tool_id
       FROM tool_alternatives a
       JOIN listings t ON t.id = a.tool_id
       JOIN listings x ON x.id = a.alternative_tool_id
       WHERE a.status='published' AND t.status='published'
         AND x.status='published' AND t.type='tool' AND x.type='tool'
       ORDER BY a.sort_order ASC`,
    )
      .all<Row>()
      .catch(() => ({ results: [] as Row[] })),
    env.DB.prepare(
      "SELECT listing_id, is_open_source, origin_country FROM tool_profiles",
    )
      .all<Row>()
      .catch(() => ({ results: [] as Row[] })),
  ]);
  const overrideByPath = new Map(overrides.map((o) => [o.path, o]));
  const withOverride = (page: SitePage): SitePage => ({
    ...page,
    override: overrideByPath.get(page.path) ?? null,
  });

  const pages: SitePage[] = STATIC_SITE_PAGES.map(withOverride);

  const publishedArticles = articles.results
    .map(mapArticle)
    .filter((a) => a.status === "published");
  const totalPages = Math.ceil(publishedArticles.length / ARTICLES_PER_PAGE);
  for (let page = 2; page <= totalPages; page += 1) {
    pages.push(
      withOverride({
        path: `/articles/${page}/`,
        label: `مقالات، صفحه ${page}`,
        type: "pagination",
        status: "published",
        note: "کنونیکال این صفحه به صفحه اول مقالات است و در سایت‌مپ نیست.",
        defaults: {
          metaTitle: `مقالات | صفحه ${page} | دایرکتوری`,
          metaDescription:
            "راهنماها، مطالب آموزشی و تازه‌ترین نکات برای انتخاب بهتر و شناخت دنیای کسب‌وکارها، ابزارها و مکان‌ها.",
          canonicalUrl: `${SITE}/articles/`,
          noindex: false,
        },
        override: null,
      }),
    );
  }

  for (const row of categories.results) {
    const category = mapCategory(row);
    const rootSection =
      !category.parentId && category.listingType
        ? { business: "/businesses/", tool: "/tools/", place: "/places/" }[
            category.listingType
          ]
        : null;
    pages.push(
      withOverride({
        path: `/categories/${category.slug}/`,
        label: category.name,
        type: "category",
        status: category.status,
        ...(rootSection
          ? {
              note: `دسته اصلی است و کنونیکالش به ${rootSection} می‌رود؛ در سایت‌مپ نیست.`,
            }
          : {}),
        defaults: {
          metaTitle: category.metaTitle ?? `${category.name} | دایرکتوری`,
          metaDescription:
            category.metaDescription ??
            category.description ??
            `مقاله‌ها و راهنماهای ${category.name} در دایرکتوری.`,
          canonicalUrl: abs(
            category.canonicalUrl ?? rootSection ?? `/categories/${category.slug}/`,
          ),
          noindex: category.noindex,
        },
        override: null,
      }),
    );
  }

  for (const row of articles.results) {
    const article = mapArticle(row);
    pages.push(
      withOverride({
        path: `/articles/${article.slug}/`,
        label: article.title,
        type: "article",
        status: article.status,
        defaults: {
          metaTitle: article.metaTitle ?? `${article.title} | دایرکتوری`,
          metaDescription: article.metaDescription ?? article.excerpt,
          canonicalUrl: abs(article.canonicalUrl ?? `/articles/${article.slug}/`),
          noindex: article.noindex,
        },
        override: null,
      }),
    );
  }

  const listingById = new Map(
    listings.results.map((row) => {
      const listing = mapListing(row);
      return [listing.id, listing] as const;
    }),
  );
  const replacesNameByToolId = new Map<string, string>();
  const toolIdsWithAlternatives = new Set<string>();
  for (const relation of altRelations.results) {
    const famousId = String(relation.tool_id);
    const alternativeId = String(relation.alternative_tool_id);
    toolIdsWithAlternatives.add(famousId);
    if (!replacesNameByToolId.has(alternativeId)) {
      const famous = listingById.get(famousId);
      if (famous) replacesNameByToolId.set(alternativeId, famous.name);
    }
  }
  const profileByListingId = new Map(
    toolProfiles.results.map((row) => [String(row.listing_id), row] as const),
  );

  for (const row of listings.results) {
    const listing = mapListing(row);
    // Tool defaults mirror ToolDetail.astro exactly (shared helper).
    const profile = profileByListingId.get(listing.id);
    const isIranian =
      listing.attributes?.kind === "ir" ||
      /ایران|iran/i.test(String(profile?.origin_country ?? ""));
    const isOpenSource = Number(profile?.is_open_source) === 1;
    const toolMeta =
      listing.type === "tool"
        ? toolDetailMetaDefaults({
            name: listing.name,
            summary: listing.summary,
            replacesName: replacesNameByToolId.get(listing.id),
            kindLabel: isIranian
              ? "ایرانی"
              : isOpenSource
                ? "متن‌باز"
                : undefined,
            hasAlternatives: toolIdsWithAlternatives.has(listing.id),
          })
        : null;
    pages.push(
      withOverride({
        path: listingPath(listing),
        label: listing.name,
        type: listing.type,
        status: listing.status,
        defaults: {
          metaTitle:
            listing.metaTitle ??
            toolMeta?.metaTitle ??
            `${listing.name} | دایرکتوری`,
          metaDescription:
            listing.metaDescription ??
            toolMeta?.metaDescription ??
            listing.summary,
          canonicalUrl: abs(listing.canonicalUrl ?? listingPath(listing)),
          noindex: listing.noindex,
        },
        override: null,
      }),
    );
  }

  for (const row of altTools.results) {
    const tool = mapListing(row);
    pages.push(
      withOverride({
        path: `/tools/${tool.slug}/alternatives/`,
        label: `جایگزین‌های ${tool.name}`,
        type: "tool-alternatives",
        status: "published",
        defaults: {
          metaTitle: `جایگزین‌های ${tool.name} | دایرکتوری`,
          metaDescription: `جایگزین‌های بررسی‌شده برای ${tool.name}، همراه با دلیل انتخاب، کاربرد و تفاوت‌های هر گزینه.`,
          canonicalUrl: `${SITE}/tools/${tool.slug}/alternatives/`,
          noindex: tool.noindex,
        },
        override: null,
      }),
    );
  }

  for (const row of cities.results) {
    const city = mapCity(row);
    pages.push(
      withOverride({
        path: `/cities/${city.slug}/`,
        label: `راهنمای ${city.name}`,
        type: "city",
        status: city.status,
        defaults: {
          metaTitle: city.metaTitle ?? `راهنمای ${city.name} | دایرکتوری`,
          metaDescription:
            city.metaDescription ??
            city.description ??
            `کسب‌وکارها، خدمات و مکان‌های ${city.name} در استان ${city.province}.`,
          canonicalUrl: abs(city.canonicalUrl ?? `/cities/${city.slug}/`),
          noindex: city.noindex,
        },
        override: null,
      }),
    );
  }

  return pages;
}

export function registerPageSeoRoutes(app: Hono<AppBindings>) {
  app.get("/api/admin/pages", async (c) => {
    const pages = await buildSitePageInventory(c.env);
    return c.json({ items: pages, total: pages.length });
  });

  app.put(
    "/api/admin/pages/seo",
    bodyLimit({ maxSize: 16 * 1024 }),
    async (c) => {
      const parsed = pageSeoOverrideInputSchema.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success) {
        return err(c, 400, "invalid_input", "مقادیر سئو معتبر نیستند.");
      }
      const input = parsed.data;
      const inventory = await buildSitePageInventory(c.env);
      if (!inventory.some((page) => page.path === input.path)) {
        return err(c, 404, "page_not_found", "این صفحه در سایت وجود ندارد.");
      }
      const clean = (value: string | null | undefined) =>
        value === undefined || value === null || value.trim() === ""
          ? null
          : value.trim();
      const values = {
        metaTitle: clean(input.metaTitle),
        metaDescription: clean(input.metaDescription),
        canonicalUrl: clean(input.canonicalUrl),
        ogTitle: clean(input.ogTitle),
        ogDescription: clean(input.ogDescription),
        ogImage: clean(input.ogImage),
        noindex: input.noindex ?? null,
      };
      const isEmpty = Object.values(values).every((v) => v === null);
      if (isEmpty) {
        await c.env.DB.prepare(
          "DELETE FROM page_seo_overrides WHERE path = ?",
        )
          .bind(input.path)
          .run();
        return c.json({ ok: true, override: null });
      }
      const updatedAt = nowIso();
      await c.env.DB.prepare(
        `INSERT INTO page_seo_overrides
           (path, meta_title, meta_description, canonical_url, og_title,
            og_description, og_image, noindex, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           meta_title = excluded.meta_title,
           meta_description = excluded.meta_description,
           canonical_url = excluded.canonical_url,
           og_title = excluded.og_title,
           og_description = excluded.og_description,
           og_image = excluded.og_image,
           noindex = excluded.noindex,
           updated_at = excluded.updated_at`,
      )
        .bind(
          input.path,
          values.metaTitle,
          values.metaDescription,
          values.canonicalUrl,
          values.ogTitle,
          values.ogDescription,
          values.ogImage,
          values.noindex === null ? null : values.noindex ? 1 : 0,
          updatedAt,
        )
        .run();
      return c.json({
        ok: true,
        override: { path: input.path, ...values, updatedAt },
      });
    },
  );
}
