// @ts-check
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import snapshot from "./src/data/generated/public-content.json" with { type: "json" };

// Noindex pages stay out of the sitemap, matching their robots meta.
const segment = { business: "businesses", place: "places", tool: "tools" };
const noindexPaths = new Set([
  ...snapshot.listings
    .filter((l) => l.noindex)
    .map((l) => `/${segment[l.type]}/${l.slug}/`),
  ...snapshot.articles
    .filter((a) => a.noindex)
    .map((a) => `/articles/${a.slug}/`),
  ...snapshot.categories
    .filter((c) => c.noindex)
    .map((c) => `/categories/${c.slug}/`),
  ...snapshot.cities.filter((c) => c.noindex).map((c) => `/cities/${c.slug}/`),
  // Root section categories canonicalize to /businesses/, /tools/ and
  // /places/, so their /categories/<slug>/ duplicates stay out.
  ...snapshot.categories
    .filter((c) => !c.parentId && c.listingType)
    .map((c) => `/categories/${c.slug}/`),
  ...snapshot.listings
    .filter((l) => l.type === "tool" && l.noindex)
    .map((l) => `/tools/${l.slug}/alternatives/`),
  // Panel «همه صفحات» overrides: noindex pages and pages canonicalized
  // elsewhere stay out of the sitemap.
  ...(snapshot.pageSeoOverrides ?? [])
    .filter(
      (o) =>
        o.noindex === true ||
        (o.canonicalUrl &&
          o.canonicalUrl !== `https://arshiasdrl.ir${o.path}`),
    )
    .map((o) => o.path),
]);
// A panel override can also force-index a page whose content default
// is noindex; then it belongs back in the sitemap.
for (const override of snapshot.pageSeoOverrides ?? []) {
  if (override.noindex === false && !override.canonicalUrl) {
    noindexPaths.delete(override.path);
  }
}

// Static-first public site. No SSR adapter: ordinary visits are served as
// static assets from Cloudflare account and never invoke a Worker or D1.
export default defineConfig({
  site: "https://arshiasdrl.ir",
  output: "static",
  trailingSlash: "always",
  build: { inlineStylesheets: "always" },
  integrations: [
    react(),
    sitemap({
      // Search and filter states are not indexable landing pages.
      filter: (page) =>
        !page.includes("/search/") &&
        !page.includes("/login/") &&
        !page.includes("/404") &&
        !page.includes("/page/") &&
        !/\/articles\/\d+\/$/.test(new URL(page).pathname) &&
        ![...noindexPaths].some((path) => page.endsWith(path)),
      serialize(item) {
        const path = new URL(item.url).pathname;
        const dated = [
          ...snapshot.listings.map((l) => [`/${segment[l.type]}/${l.slug}/`, l.updatedAt]),
          ...snapshot.articles.map((a) => [`/articles/${a.slug}/`, a.updatedAt]),
          ...snapshot.categories.map((c) => [`/categories/${c.slug}/`, c.updatedAt]),
          ...snapshot.cities.map((c) => [`/cities/${c.slug}/`, c.updatedAt]),
        ].find(([p]) => p === path);
        if (dated?.[1]) item.lastmod = dated[1];
        return item;
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
