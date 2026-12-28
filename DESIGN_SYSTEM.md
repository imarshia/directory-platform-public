# Directory Platform — Design System

**Version:** 1.0 — 20 December 2026  
**Status:** Initial implementation specification. Adapted from Raibod Design System v3.4 for the Directory Platform. This document supersedes the Raibod-specific UI rules for this project only.  
**Scope:** Visual language, color, typography, layout, responsive behavior, accessibility, shared components, public directory patterns, admin UI patterns, design tokens, and implementation guidance.  
**Not in scope:** Product requirements, business rules, database schema, API contracts, authentication policy, moderation policy, or content strategy. Keep those in separate product and technical specifications.  
**Product type:** General-purpose directory and discovery platform for businesses and services, digital tools and resources, and places / city guides in Iran.  
**Public stack:** Astro + TypeScript + Tailwind CSS v4. Static rendering is preferred; use server rendering only where it is necessary.  
**Interactive UI:** React integration may be used for genuinely interactive widgets. HeroUI v3 components are React components and must be used inside React islands; do not try to use them as native Astro components.  
**Backend:** Cloudflare Workers + D1, with R2 for uploaded media where needed. The API and Cloudflare account boundaries are defined in the technical architecture document, not here.  
**Font:** Vazirmatn variable, weights 100–900, Arabic and Latin subsets.  
**Icons:** Lucide only. No emoji as interface icons.  
**Language:** Persian (`fa`).  
**Direction:** RTL (`lang="fa" dir="rtl"`).  
**Themes:** Light and Dark are supported. Light is the default presentation; respect the user's saved preference and optionally the operating-system preference.  
**Date display:** Jalali date, `YYYY/MM/DD`, Latin digits, with `dir="ltr"` on the date element. Use one format consistently across the product.

---

## 0. How to use this file

Place this file at the project root as `DESIGN_SYSTEM.md`. It is the design and UI implementation source of truth for the Directory Platform.

1. Read this file before designing or implementing any page or component.
2. Use semantic design tokens from section 9. Do not scatter raw hex values or arbitrary font sizes across components.
3. If a required token, component state, or interaction is not specified, record it as an open decision. Do not silently invent a new brand color, spacing value, or component pattern.
4. Keep shared visual rules consistent across the public website and admin panel. The public website may use fewer components, but it must not create a separate visual identity.
5. Do not copy Raibod product-specific language, screens, or workflows into this project. Raibod-specific components such as appointment calendars, prescriptions, invoices, patients, optical inventory, and booking flows are not part of this directory system.
6. Any material change to this file requires a version increment and a changelog entry.

### 0.1 Implementation architecture

- Astro owns page composition, routing, content delivery, and SEO-friendly HTML.
- Public pages should be statically generated or pre-rendered whenever practical. Do not hydrate an entire page only to render static content.
- Use React islands only for interactions that need client-side state, such as autocomplete, complex filters, a theme toggle, or an admin widget.
- HeroUI v3 is React-based. Use it only inside the React integration and only for components that benefit from its accessibility and interaction behavior. Do not make every static card or section a React island.
- Tailwind CSS v4 is the styling layer. Shared design tokens are defined in CSS and exposed to Tailwind through `@theme inline`.
- Workers provide API functionality. D1 is the structured content database. R2 is for media files if needed. Do not place images or binary files in D1.
- Public and admin deployments may live in separate Cloudflare accounts, as defined by the technical architecture. This design system does not assume cross-account Service Bindings.
- The public site must remain useful if nonessential JavaScript fails. Search enhancements and filters may require JavaScript, but core page content and listing details must be present in the initial HTML.

### 0.2 React / HeroUI integration rules

- Pin exact installed versions in `package.json` and the lockfile. Do not use floating dependency versions for the component library.
- Use HeroUI v3 APIs only. Do not copy v2 examples or patterns.
- HeroUI v3 does not require `HeroUIProvider`. Do not add it.
- If React Aria components need locale context, provide the fixed Persian locale through `I18nProvider` inside the React application boundary. The outer Astro document still sets `lang="fa"` and `dir="rtl"`.
- Confirm each component's exact API against the installed HeroUI version and official documentation before implementation. The source Raibod document contains detailed v3.2 notes, but this project must verify the installed package version rather than assume every old example remains current.
- Use native Astro components for static layout, headings, links, article cards, listing cards, and other content-first elements when React behavior is not required.
- Do not introduce Next.js-only dependencies such as `next-themes` into the Astro project. Theme behavior is defined in section 6 and implemented with a small Astro-compatible controller.

### 0.3 Tailwind and CSS setup

Use Tailwind CSS v4 and the supported Astro integration for the project's installed version. Do not add a Tailwind v3 configuration or HeroUI v2 theme configuration.

The global stylesheet must:

1. Import Tailwind CSS.
2. Import HeroUI styles only if HeroUI components are actually used in React islands.
3. Define the semantic CSS variables in section 9.
4. Map tokens using `@theme inline` so utilities use semantic names.
5. Define light and dark token values without duplicating raw colors across individual components.

Do not remove HeroUI's styles import merely to make the library headless. Do not enable a vibrant palette that changes semantic surface colors or can undermine contrast.

### 0.4 Rules for AI coding agents

For Claude Code or another coding agent:

- Read this file before changing UI.
- Use only defined semantic color, typography, spacing, radius, and shadow tokens.
- Do not use arbitrary Tailwind values such as `bg-[#C2410C]`, `text-[19px]`, or `rounded-[13px]` when a semantic token exists.
- Do not invent page sections, listing fields, verification states, filters, or business rules. If a required detail is missing, add it to an open-items list.
- Keep content pages crawlable. Do not replace server-rendered content with client-only placeholders.
- Do not add fake review counts, ratings, certifications, badges, or claims of verification.
- Before finishing, run the acceptance checklist in section 11.

---

## 1. Color

### 1.1 Brand primitives

The brand palette is intentionally limited to three core colors. Neutral and status colors are functional UI colors, not additional brand colors.

| Token | Hex | Use |
|---|---|---|
| `ink` | `#191919` | Main text, dark surfaces, strong contrast |
| `white` | `#FFFFFF` | Cards, fields, raised surfaces |
| `background` | `#F9F9F9` | Main light page background (updated 2026-12-24) |
| `accent` | `#C2410C` | Brand accent, primary actions, active states, key highlights |
| `bone` | `#F9F8F6` | Warm secondary surface (start cards, quiet bands) |
| `mist` | `#E6E8E8` | Borders, separators, neutral surface |

`bone` and `mist` are functional neutrals. They are not additional brand accents.

### 1.2 Accent behavior

The brand accent is `#C2410C` in both Light and Dark modes.

| Semantic token | Light | Dark | Use |
|---|---|---|---|
| `--accent` | `#C2410C` | `#C2410C` | Filled primary actions, selection, focus |
| `--accent-foreground` | `#FFFFFF` | `#FFFFFF` | Text/icons on the filled accent surface |
| `--accent-hover` | `#9A3412` | `#9A3412` | Hover/pressed state for filled accent actions |
| `--accent-soft` | `#FFEDD5` | `#431407` | Selected rows, subtle accent backgrounds |
| `--accent-text` | `#7C2D12` | `#FDBA74` | Accent text on normal surfaces |

Do not use `#C2410C` for small text on the dark background. Its contrast against `#191919` is below WCAG AA. Use `--accent-text` (`#FDBA74`) for accent-colored text in Dark mode.

### 1.3 Semantic tokens — Light and Dark

| Token | Light | Dark | Notes |
|---|---|---|---|
| `--background` | `#F9F9F9` | `#191919` | Page canvas |
| `--foreground` | `#191919` | `#F5F2EF` | Primary text |
| `--surface` | `#FFFFFF` | `#262624` | Cards, panels, content surfaces |
| `--surface-2` | `#F9F8F6` | `#2E2E2C` | Secondary surfaces, filter areas, table headers |
| `--surface-secondary` | `#F9F8F6` | `#2E2E2C` | HeroUI secondary surface mapping |
| `--muted` | `#787877` | `#A5A5A4` | Supporting text and metadata |
| `--border` | `#E6E8E8` | `#3A3A38` | Borders and separators |
| `--field` | `#FFFFFF` | `#262624` | Input background |
| `--field-background` | `#FFFFFF` | `#262624` | HeroUI field mapping |
| `--field-hover` | `#F5F2EF` | `#2E2E2C` | Input hover |
| `--field-focus` | `#FFFFFF` | `#262624` | Input focus background |
| `--focus` | `#C2410C` | `#FDBA74` | Focus ring |
| `--danger` | `#B91C1C` | `#F87171` | Error/destructive state |
| `--success` | `#2E7D32` | `#4ADE80` | Verified/success state where genuinely applicable |
| `--warning` | `#B45309` | `#FBBF24` | Needs-review or caution state |
| `--info` | `#155E75` | `#7DD3FC` | Informational state |

### 1.4 Status and trust labels

Use status colors only when there is a real status behind the label. Always pair color with readable text; color alone must never convey meaning.

Suggested directory labels:

| Label | Visual treatment | Meaning |
|---|---|---|
| اطلاعات بررسی‌شده | `success` | Information has been checked against a defined source or process |
| نیازمند بررسی مجدد | `warning` | Information may be outdated or requires rechecking |
| تأییدنشده | `default` / neutral | The platform has not verified the information |
| منبع رسمی | `info` | The linked or cited source is an official source |
| تجربه شخصی | `accent` or neutral | The author has actually used or visited the subject |
| بررسی و تحقیق | `default` / neutral | Content is based on research, not necessarily first-hand use |

Do not label a listing as verified simply because it was added to the directory. Keep the source of a claim distinct from the verification status of the listing.

### 1.5 Contrast rules

The following ratios are inherited from the source palette and must be preserved:

- `#191919` on `#FFFFFF`: 17.58:1 (AAA).
- `#FFFFFF` on `#C2410C`: 5.18:1 (AA).
- `#C2410C` on `#FFFFFF`: 5.18:1 (AA).
- `#C2410C` on `#F5F2EF`: 4.64:1 (AA for normal text).
- `#C2410C` on `#191919`: 3.40:1 (below AA for normal text); do not use as Dark-mode text.
- `#FDBA74` on `#191919`: 10.43:1 (AAA).

Recheck contrast after any color-token change. Do not adjust opacity to simulate a new brand color when doing so makes text or controls fail contrast.

### 1.6 Color usage rules

**60-30-10 rule (applies to every page, homepage first):**

- **60% neutral background:** #F9F9F9 canvas (`--background`), bone/mist quiet surfaces and borders. The page breathes on neutrals.
- **30% secondary ink/surface:** ink text and dark ink blocks (`--foreground`), `--surface-2` cards, panels and footer. Structure and hierarchy come from ink, not color.
- **10% brand orange accent only:** `#C2410C` for the logo, one primary action per view, the search button, active states, focus, and a single highlighted word or mark. Never a large orange section background, never orange body text blocks.

- Keep the page predominantly #F9F9F9 / light in Light mode, with white reserved for cards and fields. The orange is an accent, not a full-page background color.
- Use orange for primary actions, active navigation, selected filters, focus, and a small number of meaningful highlights.
- Use dark ink for headings and body text.
- Use bone for quiet section backgrounds, filter panels, and secondary cards. Use mist for borders rather than dark outlines.
- Do not use orange for large body-text blocks or every icon in a section.
- One dominant primary action per view. Secondary actions should use outline, secondary, tertiary, or ghost treatment.
- Do not introduce a second brand accent without revising this file.

---

## 2. Typography

**Font:** Vazirmatn variable, weights 100–900, Arabic and Latin subsets. Use `font-display: swap`.

The scale follows a Major Third ratio (approximately 1.25×) from a 16px base. All line heights are multiples of 4px. Do not add arbitrary sizes outside the scale.

| Style | Size | Weight | Line height | Use |
|---|---:|---:|---:|---|
| `display-2xl` | 60px | 800 | 64px | Exceptional homepage hero only |
| `display-xl` | 48px | 800 | 56px | Homepage hero / major campaign headline |
| `display-lg` | 40px | 800 | 48px | Compact hero / large editorial title |
| `h1` | 32px | 700 | 40px | Main page title |
| `h2` | 25px | 700 | 32px | Section heading |
| `h3` | 20px | 600 | 28px | Card or subsection title |
| `body-lg` | 20px | 400 | 32px | Introductory paragraph |
| `body` | 16px | 400 | 28px | Default text |
| `body-sm` | 14px | 400 | 24px | Metadata, filters, secondary descriptions |
| `caption` | 12px | 500–700 | 16px | Labels, chips, timestamps |
| `button` | 16px | 600 | 24px | Button labels |

### Rules

- Use fluid `clamp()` values for display headings, H1, and H2 where appropriate. Preserve the scale's minimum and maximum values.
- Keep headings at the same hierarchy level consistent across the site.
- Keep body copy readable. Target a maximum line length of approximately 65 characters for long-form text.
- No Persian italic styling. Do not simulate bold with CSS if the font weight is not loaded.
- Persian UI uses RTL. Latin names, URLs, email addresses, phone numbers, numeric values, prices, and codes should have appropriate `dir="ltr"` or `unicode-bidi` handling.
- Use Latin digits for dates, IDs, phone numbers, numeric values, and codes. Apply tabular numerals (`font-feature-settings: "tnum"`) to aligned numeric values.
- Listing descriptions should be concise and scannable; do not reduce body text to caption size to fit more content into a card.

---

## 3. Spacing, Radius, Shadow, Motion, Layout, Breakpoints

### 3.1 Spacing scale

Use a 4px base grid. Allowed spacing values:

`4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 80 / 96`

Use the smaller steps for control internals and the larger steps for page sections. Do not add arbitrary spacing values unless a real layout issue requires an explicit design-system update.

### 3.2 Layout

| Item | Specification |
|---|---|
| Public content max width | 1280px |
| Wide editorial / search results max width | 1280px |
| Reading column max width | 760px |
| Desktop page gutter | 24px |
| Tablet page gutter | 24px |
| Mobile page gutter | 16px |
| Public header height | 72px desktop; compact on mobile |
| Admin topbar height | 64px |
| Admin sidebar width | 256px; collapses to drawer on tablet/mobile |
| Admin content max width | 1440px |
| Grid | 12 columns desktop; 8 tablet; 4 mobile |

Use a centered content container. Do not stretch long text or listing detail content across the entire viewport just because the screen is wide.

### 3.3 Radius and elevation

- Base radius: `12px`.
- Small control radius: `8px`.
- Card radius: `12px`.
- Modal / drawer radius: `16px` where applicable.
- Pill radius: `24px`.
- Card shadow: `0 1px 2px rgb(0 0 0 / 0.06)`.
- Modal shadow: `0 8px 24px rgb(0 0 0 / 0.12)`.
- Prefer a thin border over a heavy shadow. Most directory cards should use a border and no visible shadow until hover/focus.
- Do not wrap every piece of content in a card. Use whitespace and section backgrounds to create hierarchy.

HeroUI v3 defaults can use larger radii. Confirm that rendered buttons and cards match this system rather than inheriting a 24px default radius unintentionally.

### 3.4 Motion

- Hover / active feedback: 150ms.
- Color and theme transitions: 250ms.
- Modal / drawer transitions: 350ms.
- Easing: `cubic-bezier(.22,.61,.36,1)`.
- Respect `prefers-reduced-motion`. Reduce or remove nonessential transitions and animations.
- Do not animate layout or cards in ways that delay navigation or reduce readability.

### 3.5 Breakpoints

| Breakpoint | Width | Layout behavior |
|---|---|---|
| Mobile | under 768px | 16px page gutter, single-column content, navigation collapses, filters use drawer or accordion |
| Tablet | 768–1023px | 24px gutter, two-column cards where content allows, sidebar becomes drawer |
| Desktop | 1024px and up | 24px gutter, multi-column grids, full navigation, admin sidebar visible |

### 3.6 Component dimensions

- Buttons and form controls: minimum height 44px.
- Inputs: 44–48px high depending on context.
- Touch targets: minimum 44×44px.
- Listing card image ratios: use a consistent crop per card family; avoid stretching logos or portrait photography into landscape crops.
- Category icon containers: 40–48px depending on card size.
- Admin table rows: target 44–48px.

---

## 4. Icons and imagery

### 4.1 Icons

- Lucide only. No emoji icons and no decorative icon packs mixed with Lucide.
- Standard grid: 24×24, stroke width 2.
- Standard sizes: 16px in dense metadata and table cells, 20px in buttons and navigation, 24px in category cards and empty states.
- Icon color inherits text color, muted color, or accent for active state only.
- Icons must not be used as the sole label for an important action. Provide accessible names and visible text where needed.
- Use direction-aware icons in RTL layouts. Verify chevron and arrow direction in the rendered UI.

### 4.2 Images and logos

- Use real, relevant images for places and businesses when they add useful information.
- Keep logos in a contained logo frame with `object-fit: contain`; do not crop logos.
- Use `object-fit: cover` for place photography and editorial thumbnails. Keep crop behavior consistent within each component family.
- Define an aspect ratio for each image slot. Do not allow cards in the same row to become misaligned because image heights vary.
- Use a neutral `bone` background behind logos or product/tool marks when their source background is transparent or unknown.
- Every informative image needs meaningful Persian alt text. Decorative images use empty alt text.
- Do not use generic stock imagery as a substitute for a real listing image when the image implies a specific venue, business, or product.
- If a listing has no image, use a deliberate neutral placeholder with an appropriate Lucide icon or initials. Do not use a broken-image icon or random illustration.

---

## 5. Components and patterns

This section defines visual behavior and composition. When using HeroUI, confirm exact props and compound-component APIs against the pinned installed version. Where a component is static or content-first, prefer Astro markup instead of hydrating a React component.

### 5.1 Buttons

Use a single primary action per view or local action group.

- `primary`: orange background with white label; main action.
- `secondary`: dark or neutral filled treatment for a secondary action.
- `outline`: transparent surface with border.
- `ghost`: no visible container until hover/focus.
- `danger`: destructive action only, paired with confirmation when needed.
- Sizes: small, medium, large, mapped to the component library's supported sizes.
- Use an icon only when it improves recognition; icon-only buttons require an accessible label and a 44px target.
- Do not use the orange primary style for every link or control.

### 5.2 Links and navigation

- Use semantic anchors for navigation. A clickable card must contain a meaningful link, not only a JavaScript click handler.
- Distinguish inline links from buttons. Navigation is a link; an action that changes data is a button.
- Links in body text may use underline or a clear hover/focus treatment; do not rely on orange alone to communicate link behavior.
- Header navigation should remain short. Group secondary links under a menu instead of filling the top bar with every category.
- The active navigation item uses a clear text and/or surface state. Do not use a tiny orange indicator as the only active-state signal.

### 5.3 Search field and search bar

Search is a primary discovery interaction for the platform.

- The main search field must be visually dominant in the homepage hero and easy to find on mobile.
- Placeholder example: «دنبال چه کسب‌وکار، مکان یا ابزاری می‌گردی؟»
- A visible label or accessible name is required; placeholder text is not a substitute for a label.
- Enter submits the search. Clear action is keyboard accessible.
- Autocomplete results should show a clear title, category/type, and optional location. Do not display a result count or rating unless it is real.
- Category and city filters are optional refinements, not mandatory fields for a basic search.
- Show loading, no-results, and error states. Do not leave the user with an empty dropdown.
- Search query and meaningful filters should be reflected in the URL so results can be shared.
- Search result pages must render a useful server-side or statically available state; do not make the entire result page client-only.

### 5.4 Form fields

Composition: visible `Label` + input / textarea + optional `Description` + `FieldError`.

- Labels are always visible above the field.
- Placeholder text is a short example, not the label.
- Field height: 44–48px.
- Focus ring: 2px using `--focus`.
- Error text: 12px, danger color, icon plus a clear explanation and correction guidance.
- Disabled and read-only states must be visually distinct.
- Use a numeric field for prices and quantities. Handle currency and units as visible suffix/prefix text, not as an unexplained number.
- Do not require fields that are not necessary to publish a useful listing.

### 5.5 Select, autocomplete, and filters

- Use a simple Select for short, closed option lists.
- Use searchable autocomplete / combobox for long lists such as cities and categories.
- Filters should be understandable, removable, and reflected in the URL when useful.
- Provide a clear-all action when multiple filters are active.
- On mobile, use a filter drawer or collapsible filter area. Keep the result count and active filters visible.
- Do not expose internal category IDs or technical labels in the interface.
- Avoid excessive filters on the homepage. Put detailed filters on search and category pages.

### 5.6 Cards — shared rules

Cards should create a consistent visual language across businesses, tools, places, and articles without forcing identical fields onto different content types.

- Use a shared base card: media / logo area, category or type label, title, short summary, relevant metadata, and a clear navigation target.
- Keep titles to a predictable number of lines; use line clamping only when it does not hide essential information.
- Use a consistent image ratio and internal spacing within each card family.
- Card hover should be subtle: border or surface change, not a large scale animation.
- Entire-card navigation is acceptable only when nested buttons/links are not needed. Otherwise, make the title or a dedicated action the link.
- Do not add rating stars, review counts, prices, or verification marks unless the data exists and the meaning is defined.

#### 5.6.1 Business / service card

Suggested content order:

1. Business logo or representative image.
2. Business name.
3. Main category / service type.
4. City or service area, if relevant.
5. Short factual description.
6. Optional trust or data-status label.

Do not display a street address, phone, or opening hours in the compact card unless it is important to the discovery context. Put full contact details on the listing detail page.

#### 5.6.2 Place card

Suggested content order:

1. Real place photograph.
2. Place name.
3. Place category (restaurant, cafe, leisure, education, etc.).
4. City / neighborhood.
5. Optional useful metadata such as price level or opening status, only when maintained and current.

Do not show “open now” unless the hours and time zone are reliable and the calculation is correct.

#### 5.6.3 Tool / resource card

Suggested content order:

1. Tool logo or product screenshot.
2. Tool / resource name.
3. Category or use case.
4. Short explanation of what it helps the user do.
5. Optional pricing model or platform support, if current and sourced.

Do not label a tool as free if only a trial or free tier is available. Use clear wording such as «رایگان»، «پلن رایگان دارد» or «پولی» only when supported by current source information.

#### 5.6.4 Article card

Suggested content order:

1. Cover image.
2. Content category.
3. Article title.
4. Short excerpt.
5. Publish or update date.

Article title is the primary link. Do not make metadata compete with the title.

### 5.7 Category cards

- Use a clear icon or relevant image, category name, and optional item count.
- Keep the three primary content groups visually equal: businesses and services, tools and resources, and places / city guides.
- Avoid using different colors to imply that one primary group is more important than another. Use the same component and brand palette.
- Display counts only when they are accurate and updated.

### 5.8 Chips, badges, and verification labels

- Use a standalone Chip for labels such as «بررسی‌شده»، «نیازمند بررسی» or «منبع رسمی».
- Use Badge only as a small marker attached to another element, such as an unread count.
- Every status requires visible text. Do not show green/orange/red dots without labels when the status matters.
- Use neutral styling for generic categories. Reserve status colors for real status information.
- Distinguish an author's evidence type (personal experience, research, official source, community suggestion) from the status of the listing's data.

### 5.9 Breadcrumbs

- Use breadcrumbs on category, city, search, and listing detail pages when they improve orientation.
- Keep the hierarchy concise, usually no more than 4 levels.
- The final item is the current page and is not a link.
- Confirm separator direction and spacing in RTL. Use direction-aware icons.

### 5.10 Tabs and segmented controls

- Use tabs only when the panels are genuinely related views of the same page or entity.
- Do not use tabs as a replacement for site navigation or category IA.
- Keep tab labels short and make the selected state obvious beyond color alone.
- On mobile, allow horizontal scrolling when tabs exceed the viewport; do not shrink the labels until they are unreadable.

### 5.11 Dropdown menus

- Use dropdown menus for secondary actions such as copy link, edit, report, or more options.
- Include keyboard support, focus management, and clear action labels.
- Destructive actions use a danger style and require a confirmation dialog when they can cause irreversible data loss.

### 5.12 Modal and drawer

- Use a modal for short, focused decisions or confirmation.
- Use a drawer for mobile filters and longer side-context forms where preserving the current page matters.
- On mobile, prefer a bottom drawer for filters; on desktop, side placement may be used if it matches the interaction.
- Trap focus, support Escape when dismissible, return focus to the trigger, and prevent background scroll where appropriate.
- Delete, archive, or irreversible actions use an explicit confirmation dialog, not a generic informational modal.

### 5.13 Toast and alerts

- Use toast notifications for brief confirmations, not for important information that must remain visible.
- Avoid showing a toast for every routine interaction.
- Alerts are used for inline errors, important information, and persistent warnings.
- Error alerts include an icon, a title or short summary, and a useful next step.
- Keep one visible toast message concise. Avoid stacking more than three at once.

### 5.14 Skeleton, loading, empty, and error states

- Skeleton dimensions must match the content they replace to prevent layout shift.
- Use skeletons for content loading, not as decoration.
- Empty states explain why there is no content and what the user can do next.
- Search empty state should preserve the query and suggest removing a filter or trying a related term.
- Error states distinguish between a temporary loading issue and a missing / unavailable listing.
- Never present an empty card grid with no explanation.

### 5.15 Pagination and result lists

- Use pagination for long, indexable category and search result pages when server-side pagination is appropriate.
- Preserve query and filter parameters between pages.
- Show the current page and a useful result range when the total count is known.
- For infinite scroll, provide a crawlable paginated URL or equivalent server-rendered fallback. Do not rely solely on an endlessly appended client-side list.
- Avoid combining pagination and infinite scroll without a clear product reason.

### 5.16 Admin tables and management UI

The admin panel uses the same colors, typography, controls, and feedback styles, but its layout may be denser than the public website.

- Table header uses `surface-2`.
- Table body text: 14px.
- Row height target: 44–48px.
- Row hover uses `surface-2`; selected row uses `accent-soft`.
- Pagination appears below the table.
- On mobile, tables scroll horizontally. Do not silently hide important columns without a product decision.
- Row actions belong in a clearly labeled action menu. Destructive actions require confirmation.
- Status is a Chip with text, not a colored dot alone.
- Use skeleton rows during loading and a deliberate empty state when no records exist.

### 5.17 Public listing detail page

The listing detail page should prioritize trust, comprehension, and the next useful action.

Recommended information hierarchy:

1. Breadcrumbs.
2. Name, category, and location / use-case context.
3. Logo or primary image.
4. Concise factual summary.
5. Main attributes that help the user decide.
6. Contact, website, map, or external action when available.
7. Evidence / source information and last-checked date.
8. Related listings or helpful guides where relevant.

Do not add all possible fields to every listing type. Business, tool, and place pages have different relevant attributes. Keep page headings semantic and maintain one clear H1.

### 5.18 Homepage / discovery patterns

The homepage is a discovery and search entry point, not a corporate landing page.

- The hero communicates that users can discover businesses, services, tools, resources, and places.
- The main search action is the strongest element in the first viewport.
- The three primary content groups have equal visual weight.
- Featured listings and editorial picks must be based on real content and clear selection criteria.
- City discovery should only show cities with enough useful content to justify a destination page.
- Do not show empty or fake metrics (e.g., “10,000 listings”) before the platform has real data.
- The page should not repeat the same content type in every section. Balance search, categories, useful listings, city discovery, and editorial content.
- On mobile, put search and the three main discovery paths before secondary editorial sections.

---

## 6. Light and Dark themes

The public directory is Light only: no dark mode and no theme toggle. Dark tokens below remain available to the admin app only.

| Element | Light | Dark |
|---|---|---|
| Background | `#FFFFFF` | `#191919` |
| Surface | `#FFFFFF` | `#262624` |
| Secondary surface | `#F5F2EF` | `#2E2E2C` |
| Text | `#191919` | `#F5F2EF` |
| Muted text | `#787877` | `#A5A5A4` |
| Border | `#E6E8E8` | `#3A3A38` |
| Accent | `#C2410C` | `#C2410C` |
| Accent text | `#7C2D12` | `#FDBA74` |

### Theme behavior

- Public site: always Light, regardless of system preference or any previously saved preference. Do not render a theme toggle or dark-theme styles on public pages.
- Admin app: may keep its Light/Dark toggle and persisted preference.
- Do not use `next-themes` in Astro.
- Theme transition: 250ms for colors only. Respect reduced motion.
- Do not change typography, spacing, radius, layout, or icon geometry between themes.
- Images and brand marks should remain legible on the public Light theme and in both admin themes.
- Recheck every public surface, border, muted label, badge, and focus state in Light; recheck admin surfaces in both themes.

---

## 7. Print

Printing is not a core MVP interaction. Browser print should still produce a usable, readable page for listing details and articles.

- Print is always Light, regardless of the active theme.
- Hide global navigation, search controls, sticky UI, admin sidebar, and nonessential actions.
- Keep the page title, main listing/article information, address and contact details when present, source details, and relevant links.
- Use Vazirmatn, black text, light-gray borders, and no screen shadows.
- Use A4 as the default print page size.
- Do not add invoice, prescription, or other Raibod-specific print layouts.

---

## 8. Accessibility and content integrity

- Meet WCAG 2.2 AA as the baseline for text, controls, focus, and interactions.
- All interactive controls are keyboard operable. Support Tab, Enter, Space, and Escape where appropriate.
- Focus indicators are visible and at least 2px, using the semantic focus token.
- Touch targets are at least 44×44px.
- Labels are visible; placeholders do not replace labels.
- Validation errors include text and an icon, not color alone.
- Status labels include text, not color alone.
- Images use accurate Persian alt text. Do not infer image details that are not visible or supported.
- Heading structure is semantic: one H1 per page, followed by ordered H2/H3 levels.
- Links have descriptive labels. Avoid vague labels such as «اینجا کلیک کنید» where the destination can be described.
- Do not use color as the only way to distinguish business types, content provenance, selection, or status.
- Respect `prefers-reduced-motion`.
- Dynamic controls announce their state and results to assistive technologies.
- Keep text zoom and browser zoom usable. Do not lock the viewport or disable zoom.

### Content integrity and trust

- Clearly distinguish first-hand experience from research, official-source information, and community submissions.
- Include a source or evidence link for claims that can be checked externally.
- Show a last-checked date for time-sensitive listing data when available.
- Do not claim “verified”, “official”, “best”, or “recommended” without a defined and supportable basis.
- Ratings and reviews require an actual collection method and moderation policy. Until that exists, do not display rating stars or invented review counts.
- If information is missing, omit it or label it as unavailable. Do not fabricate contact details, addresses, hours, prices, features, or availability.

---

## 9. Design tokens — `src/styles/global.css`

The following is the source token mapping. Adjust import paths to match the installed Astro and React integrations, but do not change token values without a versioned design-system update.

```css
@import "tailwindcss";
/* Import HeroUI styles only when HeroUI React islands are part of this app. */
@import "@heroui/styles";

:root,
[data-theme="light"] {
  color-scheme: light;
  --background: #F9F9F9;
  --foreground: #191919;
  --surface: #FFFFFF;
  --surface-2: #F9F8F6;
  --surface-secondary: #F9F8F6;
  --muted: #787877;
  --border: #E6E8E8;
  --accent: #C2410C;
  --accent-foreground: #FFFFFF;
  --accent-hover: #9A3412;
  --accent-soft: #FFEDD5;
  --accent-text: #7C2D12;
  --field: #FFFFFF;
  --field-background: #FFFFFF;
  --field-hover: #F5F2EF;
  --field-focus: #FFFFFF;
  --focus: #C2410C;
  --danger: #B91C1C;
  --success: #2E7D32;
  --warning: #B45309;
  --info: #155E75;
  --radius: 0.75rem;
  --font-sans: "Vazirmatn", system-ui, Tahoma, sans-serif;
}

[data-theme="dark"] {
  color-scheme: dark;
  --background: #191919;
  --foreground: #F5F2EF;
  --surface: #262624;
  --surface-2: #2E2E2C;
  --surface-secondary: #2E2E2C;
  --muted: #A5A5A4;
  --border: #3A3A38;
  --accent: #C2410C;
  --accent-foreground: #FFFFFF;
  --accent-hover: #9A3412;
  --accent-soft: #431407;
  --accent-text: #FDBA74;
  --field: #262624;
  --field-background: #262624;
  --field-hover: #2E2E2C;
  --field-focus: #262624;
  --focus: #FDBA74;
  --danger: #F87171;
  --success: #4ADE80;
  --warning: #FBBF24;
  --info: #7DD3FC;
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-surface: var(--surface);
  --color-surface-2: var(--surface-2);
  --color-surface-secondary: var(--surface-secondary);
  --color-muted: var(--muted);
  --color-border: var(--border);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-accent-hover: var(--accent-hover);
  --color-accent-soft: var(--accent-soft);
  --color-accent-text: var(--accent-text);
  --color-field: var(--field);
  --color-field-background: var(--field-background);
  --color-field-hover: var(--field-hover);
  --color-field-focus: var(--field-focus);
  --color-focus: var(--focus);
  --color-danger: var(--danger);
  --color-success: var(--success);
  --color-warning: var(--warning);
  --color-info: var(--info);
  --radius: var(--radius);
  --font-sans: var(--font-sans);
  --text-h1: clamp(1.5625rem, 3vw + 0.75rem, 2rem);
  --text-h2: clamp(1.25rem, 2vw + 0.75rem, 1.5625rem);
  --text-h3: 1.25rem;
  --text-body: 1rem;
  --text-body-sm: 0.875rem;
  --text-caption: 0.75rem;
}

html {
  font-family: var(--font-sans);
  background: var(--background);
  color: var(--foreground);
}

body {
  background: var(--background);
  color: var(--foreground);
}

:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    scroll-behavior: auto !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

### Token usage rules

- In UI markup, use semantic utilities such as `bg-background`, `text-foreground`, `bg-surface-2`, `border-border`, `bg-accent`, `text-accent-text`, and `text-muted`.
- Do not use `bg-accent-500` or other numeric accent classes. The accent scale is not part of this system.
- Do not hardcode colors in JSX, TSX, or Astro templates when a semantic token exists.
- Do not introduce arbitrary font sizes or radii.
- If HeroUI's internal component styles require additional standard variables, map them to the semantic tokens in one shared stylesheet. Do not maintain two conflicting token systems.

---

## 10. Suggested project file structure

The structure below is a starting point. It keeps public content components, interactive React islands, and shared styling separate.

```text
DESIGN_SYSTEM.md
src/
  layouts/
    BaseLayout.astro
    PublicLayout.astro
    AdminLayout.astro
  pages/
    index.astro
    search.astro
    categories/
    businesses/
    tools/
    places/
    cities/
    articles/
    about.astro
    contact.astro
    admin/
  components/
    layout/
      Header.astro
      Footer.astro
      Breadcrumbs.astro
    discovery/
      HeroSearch.astro
      PrimaryCategoryCard.astro
      PopularCategoryCard.astro
    listings/
      ListingCard.astro
      BusinessCard.astro
      ToolCard.astro
      PlaceCard.astro
      ListingMetadata.astro
      VerificationLabel.astro
    content/
      ArticleCard.astro
      EditorialPickCard.astro
    ui/
      Button.astro
      Icon.astro
      EmptyState.astro
      Skeleton.astro
    react/
      SearchAutocomplete.tsx
      FilterDrawer.tsx
      ThemeToggle.tsx
      AdminTable.tsx
      AdminFormControls.tsx
  styles/
    global.css
    tokens.css
  scripts/
    theme.ts
    url-state.ts
```

### Structure rules

- Astro components own static page content and reusable content-first UI.
- React components are reserved for interactions that need client-side state or an accessible compound component from HeroUI.
- `components/ui` contains low-level visual primitives. Do not put directory-specific data fetching or business logic in this folder.
- `components/listings` contains reusable directory-specific card and metadata patterns.
- Public route pages should use clear, readable URL patterns. Exact URL strategy belongs in the SEO / information architecture specification.
- Keep API Workers and D1 data-access code outside presentational components. The backend architecture is specified separately.
- If the admin panel is deployed independently, it may have its own app root, but it must import the same token definitions and component rules.

---

## 11. Acceptance checklist

Use this checklist before delivering a UI page, accepting a pull request, or handing work to an AI coding agent.

### Design system and code

- [ ] `DESIGN_SYSTEM.md` is at the project root and is treated as the implementation source of truth.
- [ ] Only semantic color tokens are used. No raw hex in individual components.
- [ ] Font is Vazirmatn and all text sizes follow the defined type scale.
- [ ] Spacing, radii, shadows, and motion follow section 3.
- [ ] Lucide is the only icon family. No emoji icons.
- [ ] Astro owns static composition. React is used only for interactive islands.
- [ ] HeroUI is used only inside React integration, with an exact version pinned and APIs checked against that version.
- [ ] No `HeroUIProvider` is added for HeroUI v3.
- [ ] No Next.js-only dependencies such as `next-themes` are introduced into the Astro project.

### Visual quality

- [ ] Light mode has a predominantly white canvas, with orange reserved for emphasis and action.
- [ ] Dark mode is checked for contrast and readable surfaces.
- [ ] `#C2410C` is not used as small text on dark backgrounds; `--accent-text` is used instead.
- [ ] Cards in the same grid have consistent media ratio, spacing, and content hierarchy.
- [ ] Business, tool, place, and article cards use the appropriate fields for their content type.
- [ ] There is one dominant primary action per view.
- [ ] No fake metrics, fake ratings, unearned verification badges, or decorative data are shown.

### Responsive and accessibility

- [ ] UI is Persian, RTL, `lang="fa" dir="rtl"`.
- [ ] Mobile uses 16px page gutters; desktop uses 24px.
- [ ] Navigation and filters work on mobile without horizontal page overflow.
- [ ] Touch targets are at least 44×44px.
- [ ] Keyboard navigation, visible focus, and accessible names are tested.
- [ ] Forms have visible labels and useful error messages.
- [ ] Images have accurate alt text or empty alt when decorative.
- [ ] Reduced-motion preference is respected.
- [ ] Status is communicated with text and not color alone.

### Search, content, and SEO behavior

- [ ] Main content is present in the initial HTML and does not depend entirely on client-side JavaScript.
- [ ] Every page has a clear H1 and a logical heading hierarchy.
- [ ] Search query and meaningful filters are preserved in the URL.
- [ ] Search results have loading, empty, and error states.
- [ ] Pagination has crawlable URLs or a server-rendered fallback.
- [ ] Listing provenance, source, and last-checked date are shown when available.
- [ ] No information is invented to fill a missing field.

---

## 12. Decisions carried over from Raibod v3.4

The following principles are intentionally retained:

- Brand core: ink `#191919`, white `#FFFFFF`, orange `#C2410C`.
- Functional neutrals: bone `#F5F2EF`, mist `#E6E8E8`.
- Light and Dark token sets, with the same orange accent in both modes.
- Dark-mode accent text uses `#FDBA74` due contrast requirements.
- Vazirmatn as the Persian typeface.
- Lucide as the only icon family.
- RTL-first Persian interface.
- Four-pixel base spacing scale.
- Visible focus, keyboard support, 44px minimum touch targets, and status labels with text.
- HeroUI v3 compound components may be used for interactive React islands, with APIs verified against the pinned installed version.

The following Raibod-specific decisions are intentionally removed or replaced:

- Next.js App Router is replaced by Astro for public page composition.
- PostgreSQL is replaced by Cloudflare D1 in the current project architecture.
- `next-themes` is replaced by an Astro-compatible theme controller using `data-theme`.
- Appointment, patient, prescription, invoice, optical inventory, and CRM-specific components are removed.
- Calendar-specific Jalali implementation rules are removed. The general Jalali date display rule remains.
- Invoice and prescription print layouts are removed. Basic browser printing for listings and articles is defined in section 7.
- Product-spec rules such as “no online shop or cart” are not carried over because they are unrelated to this directory project.

---

## 13. Open decisions — do not invent

These items require a product or implementation decision when the relevant feature is designed:

- Final platform name, logo, and logo clear-space rules.
- Whether Light/Dark theme selection follows system preference by default or always starts Light for first-time visitors. The current recommendation is Light.
- Exact listing verification workflow and criteria behind each trust label.
- Whether public users can submit listings, suggest corrections, rate, or review businesses.
- Whether listing pages show phone numbers, direct messaging, maps, opening hours, price bands, or external links by default.
- Exact search ranking, autocomplete ranking, and filter facets.
- Which category/city/filter landing pages are curated and indexable. Do not index every arbitrary filter combination by default.
- Exact admin roles and permissions. This design system only defines visual patterns.
- Whether a map component is required and which provider is used.
- Exact language for content provenance and data freshness labels.
- Whether public and admin frontends share a single Astro app or are deployed as separate frontends. The shared tokens and components remain the same either way.
- Exact HeroUI v3 patch version and Astro React integration compatibility at implementation time. Pin and verify before build.

---

## Changelog

- **v1.2 — 24 December 2026:** Dark mode removed from the public site entirely, including the header and mobile-menu toggles and all public dark-theme styles. Public pages are always Light; dark tokens remain for the admin app only.

- **v1.1 — 24 December 2026:** Homepage redesign from Arshia's new 1440 frame. Page background `--background` is now `#F9F9F9` (header, hero, sections, footer); white is reserved for the start band, cards and fields; `--surface-2`/bone is `#F9F8F6`. Hero and the dark final CTA carry the topographic wavy-line SVGs. Content width stays 1152. Article cards are transparent (no background, no border) Dirstarter style until Arshia finalizes them.

- **v1.0 — 20 December 2026:** First Directory Platform edition. Adapted Raibod Design System v3.4 for a general-purpose directory covering businesses and services, tools and resources, and places / city guides. Preserved the orange / ink / white brand palette, Vazirmatn, Lucide, RTL, spacing scale, accessibility principles, Light/Dark color tokens, and applicable HeroUI v3 patterns. Replaced Next.js-specific setup with Astro + React islands guidance, replaced PostgreSQL with the current Cloudflare D1 architecture, added directory-specific search, listing, category, article, provenance, and trust patterns, and removed patient, appointment, prescription, invoice, optical inventory, and CRM-specific rules.

**End of document — Directory Platform Design System v1.0.**
