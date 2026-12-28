import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, Chip } from "@heroui/react";
import { renderMarkdown } from "@directory/shared";
import {
  ApiError,
  articleCommentsApi,
  toolQaApi,
  crud,
  reviewsApi,
  type AdminArticleComment,
  type AdminToolQa,
  type AdminReview,
  type PublishRun,
  type Row,
} from "./lib/api";
import { ArticleEditor } from "./article-editor";
import { ToolAdminPanel } from "./tool-admin";

export interface Field {
  key: string;
  label: string;
  kind?:
    | "text"
    | "textarea"
    | "select"
    | "checkbox"
    | "number"
    | "date"
    | "category"
    | "categories"
    | "city"
    | "cover"
    | "attributeCover"
    | "attributes"
    | "markdown";
  options?: { value: string; label: string }[];
  dir?: "ltr";
  required?: boolean;
  charLimit?: number;
}

const statusField: Field = {
  key: "status",
  label: "وضعیت انتشار",
  kind: "select",
  options: [
    { value: "draft", label: "پیش‌نویس" },
    { value: "published", label: "منتشرشده" },
    { value: "archived", label: "بایگانی" },
  ],
};

const sourceTypeField: Field = {
  key: "sourceType",
  label: "نوع منبع",
  kind: "select",
  options: [
    { value: "research", label: "تحقیق" },
    { value: "personal_experience", label: "تجربه شخصی" },
    { value: "official_source", label: "منبع رسمی" },
    { value: "community_suggestion", label: "پیشنهاد جامعه" },
  ],
};

export const seoFields: Field[] = [
  { key: "metaTitle", label: "متا تایتل", charLimit: 60 },
  { key: "metaDescription", label: "متا دیسکریپشن", kind: "textarea", charLimit: 160 },
  { key: "canonicalUrl", label: "کنونیکال سفارشی (اختیاری)", dir: "ltr" },
  { key: "noindex", label: "نوایندکس شود", kind: "checkbox" },
];

export const listingFields: Field[] = [
  {
    key: "type",
    label: "نوع",
    kind: "select",
    options: [
      { value: "business", label: "کسب‌وکار" },
      { value: "place", label: "مکان" },
      { value: "tool", label: "ابزار" },
    ],
  },
  { key: "name", label: "نام", required: true },
  { key: "slug", label: "اسلاگ", dir: "ltr", required: true },
  { key: "summary", label: "خلاصه", kind: "textarea", required: true },
  { key: "description", label: "توضیحات کامل", kind: "textarea" },
  { key: "categoryId", label: "دسته‌بندی", kind: "category" },
  { key: "cityId", label: "شهر", kind: "city" },
  { key: "coverMediaId", label: "تصویر کاور", kind: "cover" },
  { key: "screenshotMediaId", label: "اسکرین‌شات محصول (فقط ابزار، صفحه جزئیات)", kind: "attributeCover" },
  { key: "websiteUrl", label: "وب‌سایت", dir: "ltr" },
  { key: "phone", label: "تلفن", dir: "ltr" },
  { key: "address", label: "آدرس" },
  { key: "attributes", label: "ویژگی‌ها", kind: "attributes" },
  statusField,
  sourceTypeField,
  { key: "sourceUrl", label: "آدرس منبع", dir: "ltr" },
  {
    key: "verificationStatus",
    label: "وضعیت بررسی",
    kind: "select",
    options: [
      { value: "unverified", label: "بررسی‌نشده" },
      { value: "checked", label: "بررسی‌شده" },
      { value: "needs_recheck", label: "نیازمند بررسی دوباره" },
    ],
  },
  { key: "lastCheckedAt", label: "آخرین بررسی", kind: "date" },
  ...seoFields,
];

/**
 * Alternatives-page tool form (2026-12-25): one record per product,
 * famous tools and their Iranian/open-source alternatives alike.
 * The cover image is the product's real logo shown on the card;
 * summary is the card tagline, description is the hover text, and
 * attributes carry the card stats the profile has no column for
 * (githubStars, lastUpdate, trial, pricingLabel, kind=ir).
 * Profile, sources and alternative relations live in
 * ToolAdminPanel below the form once the tool is saved.
 */
export const toolFields: Field[] = [
  { key: "name", label: "نام محصول", required: true },
  { key: "slug", label: "اسلاگ", dir: "ltr", required: true },
  { key: "summary", label: "متن کوتاه کارت", kind: "textarea", required: true },
  { key: "description", label: "توضیح کامل (متن روی کارت هنگام هاور)", kind: "textarea" },
  { key: "categoryId", label: "دسته‌بندی", kind: "category" },
  { key: "coverMediaId", label: "لوگوی واقعی محصول", kind: "cover" },
  { key: "screenshotMediaId", label: "اسکرین‌شات محیط محصول (صفحه جزئیات ابزار)", kind: "attributeCover" },
  { key: "websiteUrl", label: "وب‌سایت محصول", dir: "ltr" },
  { key: "attributes", label: "ویژگی‌های کارت (githubStars، lastUpdate، trial، pricingLabel)", kind: "attributes" },
  statusField,
  sourceTypeField,
  { key: "sourceUrl", label: "آدرس منبع", dir: "ltr" },
  {
    key: "verificationStatus",
    label: "وضعیت بررسی",
    kind: "select",
    options: [
      { value: "unverified", label: "بررسی‌نشده" },
      { value: "checked", label: "بررسی‌شده" },
      { value: "needs_recheck", label: "نیازمند بررسی دوباره" },
    ],
  },
  { key: "lastCheckedAt", label: "آخرین بررسی", kind: "date" },
  ...seoFields,
];

export const categoryFields: Field[] = [
  { key: "name", label: "نام", required: true },
  { key: "slug", label: "اسلاگ", dir: "ltr", required: true },
  { key: "parentId", label: "دسته والد (اختیاری)", kind: "category" },
  {
    key: "listingType",
    label: "بخش سایت (فقط دسته اصلی)",
    kind: "select",
    options: [
      { value: "", label: "همه" },
      { value: "business", label: "کسب‌وکار" },
      { value: "place", label: "مکان" },
      { value: "tool", label: "ابزار" },
    ],
  },
  { key: "description", label: "توضیحات", kind: "textarea" },
  { key: "sortOrder", label: "ترتیب نمایش", kind: "number" },
  statusField,
  ...seoFields,
];

export const cityFields: Field[] = [
  { key: "province", label: "استان", required: true },
  { key: "name", label: "نام شهر", required: true },
  { key: "slug", label: "اسلاگ", dir: "ltr", required: true },
  { key: "description", label: "توضیحات", kind: "textarea" },
  statusField,
  ...seoFields,
];

export const articleFields: Field[] = [
  { key: "title", label: "عنوان", required: true },
  { key: "slug", label: "اسلاگ", dir: "ltr", required: true },
  { key: "excerpt", label: "چکیده", kind: "textarea", required: true },
  {
    key: "bodyFormat",
    label: "قالب متن مقاله",
    kind: "select",
    options: [
      { value: "markdown", label: "مارک‌داون" },
      { value: "html", label: "HTML امن" },
    ],
  },
  {
    key: "body",
    label: "متن مقاله",
    kind: "markdown",
    required: true,
  },
  { key: "author", label: "نویسنده", required: true },
  { key: "categoryIds", label: "دسته‌بندی‌ها (می‌توانی چندتا انتخاب کنی)", kind: "categories" },
  { key: "coverMediaId", label: "تصویر کاور", kind: "cover" },
  statusField,
  sourceTypeField,
  { key: "sourceUrl", label: "آدرس منبع", dir: "ltr" },
  ...seoFields,
];

const inputClass =
  "mt-1 h-11 w-full rounded-lg border border-border bg-field px-3 text-body-sm";

function cleanBody(
  fields: Field[],
  values: Record<string, string | boolean>,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.kind === "attributes" || field.kind === "attributeCover") continue;
    const value = values[field.key];
    if (field.kind === "checkbox") body[field.key] = Boolean(value);
    else if (field.kind === "number")
      body[field.key] = value === "" ? 0 : Number(value);
    else if (value === "" || value === undefined) {
      if (!field.required) body[field.key] = null;
    } else body[field.key] = value;
  }
  return body;
}

interface Option {
  id: string;
  label: string;
}

function SearchableSelect({
  id,
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  options: Option[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.id === value);
  const filtered = options.filter((option) =>
    option.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        disabled={disabled}
        placeholder={selected ? selected.label : `جستجوی ${label}...`}
        value={open ? query : (selected?.label ?? "")}
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQuery(e.target.value)}
        className={inputClass}
      />
      {value && !disabled && (
        <button
          type="button"
          aria-label={`حذف انتخاب ${label}`}
          className="absolute end-2 top-1/2 mt-0.5 -translate-y-1/2 rounded px-2 text-body-sm text-muted hover:text-foreground"
          onMouseDown={(e) => {
            e.preventDefault();
            onChange("");
          }}
        >
          ×
        </button>
      )}
      {open && !disabled && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
          {filtered.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                className={`block w-full px-3 py-2 text-right text-body-sm hover:bg-surface-2 ${
                  option.id === value ? "bg-accent-soft font-semibold" : ""
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(option.id);
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            </li>
          ))}
          {filtered.length === 0 && (
            <li className="px-3 py-2 text-body-sm text-muted">
              موردی پیدا نشد.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}


function MultiCategoryPicker({
  categories,
  value,
  onChange,
  onCreated,
}: {
  categories: Row[];
  value: string[];
  onChange: (ids: string[]) => void;
  onCreated: (row: Row) => void;
}) {
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [parentId, setParentId] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const byId = new Map(categories.map((row) => [row.id, row]));
  const labelFor = (row: Row): string => {
    const names = [String(row.name ?? row.slug ?? row.id)];
    let parent = row.parentId ? byId.get(String(row.parentId)) : undefined;
    const seen = new Set<string>();
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id);
      names.unshift(String(parent.name ?? parent.slug ?? parent.id));
      parent = parent.parentId ? byId.get(String(parent.parentId)) : undefined;
    }
    return names.join(" / ");
  };
  const filtered = categories.filter((row) =>
    labelFor(row).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  async function createCategory() {
    setCreating(true);
    setError(null);
    try {
      const result = (await crud.create("categories", {
        name: newName.trim(),
        slug: newSlug.trim(),
        parentId: parentId || null,
        listingType: null,
        description: null,
        sortOrder: 0,
        status: "published",
        metaTitle: null,
        metaDescription: null,
        canonicalUrl: null,
        noindex: false,
      })) as { id: string };
      const row = {
        id: result.id,
        name: newName.trim(),
        slug: newSlug.trim(),
        parentId: parentId || null,
        status: "published",
      } as Row;
      onCreated(row);
      onChange([...new Set([...value, result.id])]);
      setNewName("");
      setNewSlug("");
      setParentId("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "ساخت دسته انجام نشد.");
    } finally {
      setCreating(false);
    }
  }
  return (
    <div className="mt-1 rounded-lg border border-border bg-field p-3">
      <p className="text-caption text-muted">
        مثلاً برای «بهترین کافه‌های تهران» هم «کسب‌وکارها و خدمات» را انتخاب کن، هم «کافه» و هم «تهران».
      </p>
      {value.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {value.map((id) => {
            const row = byId.get(id);
            return (
              <button key={id} type="button" onClick={() => toggle(id)}
                className="rounded-full bg-accent-soft px-3 py-1 text-caption font-semibold text-accent-text">
                {row ? labelFor(row) : id} ×
              </button>
            );
          })}
        </div>
      )}
      <input aria-label="جستجوی دسته‌بندی" placeholder="جستجوی دسته‌بندی..."
        value={query} onChange={(e) => setQuery(e.target.value)} className={inputClass} />
      <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
        {filtered.map((row) => (
          <label key={row.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-body-sm hover:bg-surface-2">
            <input type="checkbox" checked={value.includes(row.id)} onChange={() => toggle(row.id)} className="h-5 w-5" />
            <span>{labelFor(row)}</span>
            {String(row.status ?? "") !== "published" && <span className="text-caption text-muted">(پیش‌نویس)</span>}
          </label>
        ))}
        {filtered.length === 0 && <p className="px-2 py-2 text-body-sm text-muted">دسته‌ای پیدا نشد؛ پایین همین‌جا بسازش.</p>}
      </div>
      <details className="mt-3 rounded-lg border border-border bg-surface p-3">
        <summary className="cursor-pointer text-body-sm font-semibold">+ ساخت دسته جدید همین‌جا</summary>
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          <input aria-label="نام دسته جدید" placeholder="نام دسته، مثلاً بجنورد" value={newName}
            onChange={(e) => setNewName(e.target.value)} className={inputClass} />
          <input aria-label="اسلاگ دسته جدید" placeholder="slug، مثلاً bojnord" dir="ltr" value={newSlug}
            onChange={(e) => setNewSlug(e.target.value)} className={inputClass} />
          <select aria-label="دسته والد" value={parentId} onChange={(e) => setParentId(e.target.value)} className={inputClass}>
            <option value="">بدون والد</option>
            {categories.map((row) => <option key={row.id} value={row.id}>{labelFor(row)}</option>)}
          </select>
        </div>
        <Button size="sm" className="mt-3" isDisabled={creating || newName.trim().length < 2 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(newSlug.trim())}
          onPress={() => void createCategory()}>
          {creating ? "در حال ساخت..." : "ساخت و انتخاب دسته"}
        </Button>
        {error && <p role="alert" className="mt-2 text-caption font-semibold text-danger">{error}</p>}
      </details>
    </div>
  );
}

function CoverPicker({
  media,
  value,
  onChange,
  emptyLabel = "بدون کاور",
}: {
  media: Row[];
  value: string;
  onChange: (id: string) => void;
  emptyLabel?: string | undefined;
}) {
  if (media.length === 0) {
    return (
      <p className="mt-1 text-body-sm text-muted">
        هنوز تصویری در کتابخانه رسانه نیست.
      </p>
    );
  }
  return (
    <div className="mt-1 grid grid-cols-3 gap-2">
      <button
        type="button"
        onClick={() => onChange("")}
        className={`flex h-16 items-center justify-center rounded-lg border text-caption ${
          value === ""
            ? "border-accent bg-accent-soft font-semibold"
            : "border-border bg-field text-muted"
        }`}
      >
        {emptyLabel}
      </button>
      {media.map((row) => (
        <button
          key={row.id}
          type="button"
          title={String(row.altText ?? row.filename ?? "")}
          aria-pressed={value === row.id}
          onClick={() => onChange(row.id)}
          className={`overflow-hidden rounded-lg border-2 ${
            value === row.id ? "border-accent" : "border-transparent"
          }`}
        >
          <img
            src={`/api/admin/media/${row.id}/file`}
            alt={String(row.altText ?? "")}
            loading="lazy"
            className="h-16 w-full object-cover"
          />
        </button>
      ))}
    </div>
  );
}

function AttributesEditor({
  rows,
  onChange,
}: {
  rows: { key: string; value: string }[];
  onChange: (rows: { key: string; value: string }[]) => void;
}) {
  return (
    <div className="mt-1 space-y-2">
      {rows.map((row, index) => (
        <div key={index} className="flex gap-2">
          <input
            aria-label="نام ویژگی"
            placeholder="نام ویژگی"
            value={row.key}
            onChange={(e) =>
              onChange(
                rows.map((r, i) =>
                  i === index ? { ...r, key: e.target.value } : r,
                ),
              )
            }
            className="h-11 w-1/2 rounded-lg border border-border bg-field px-3 text-body-sm"
          />
          <input
            aria-label="مقدار ویژگی"
            placeholder="مقدار"
            value={row.value}
            onChange={(e) =>
              onChange(
                rows.map((r, i) =>
                  i === index ? { ...r, value: e.target.value } : r,
                ),
              )
            }
            className="h-11 w-1/2 rounded-lg border border-border bg-field px-3 text-body-sm"
          />
          <button
            type="button"
            aria-label="حذف ویژگی"
            className="rounded-lg border border-border px-3 text-body-sm text-muted hover:text-foreground"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </div>
      ))}
      <Button
        size="sm"
        onPress={() => onChange([...rows, { key: "", value: "" }])}
      >
        افزودن ویژگی
      </Button>
    </div>
  );
}

export function ResourcePage({
  resource,
  title,
  fields,
  nameKey,
  defaults,
  listingType,
}: {
  resource: string;
  title: string;
  fields: Field[];
  nameKey: string;
  defaults: Record<string, string | boolean>;
  /** When set, the listings table shows only this type (alternatives page tools). */
  listingType?: string;
}) {
  const [items, setItems] = useState<Row[]>([]);
  const [editing, setEditing] = useState<Row | null>(null);
  const [showForm, setShowForm] = useState(resource !== "articles");
  const [values, setValues] =
    useState<Record<string, string | boolean>>(defaults);
  const [attributeRows, setAttributeRows] = useState<
    { key: string; value: string }[]
  >([]);
  const [faqRows, setFaqRows] = useState<{question:string;answer:string}[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [categories, setCategories] = useState<Option[]>([]);
  const [categoryRows, setCategoryRows] = useState<Row[]>([]);
  const [cities, setCities] = useState<Option[]>([]);
  const [media, setMedia] = useState<Row[]>([]);
  const [slugCheck, setSlugCheck] = useState<
    | { state: "checking" | "available" | "taken" | "invalid"; suggestion?: string }
    | null
  >(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data =
        resource === "listings"
          ? await crud.list("listings?limit=50")
          : await crud.list(resource);
      setItems(
        listingType
          ? data.items.filter((row) => row.type === listingType)
          : data.items,
      );
      setNextCursor(data.nextCursor ?? null);
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "دریافت فهرست ناموفق بود.",
      );
    } finally {
      setLoading(false);
    }
  }, [resource, listingType]);

  useEffect(() => {
    void load();
  }, [load]);

  const articleSlug = resource === "articles" ? String(values.slug ?? "").trim() : "";
  useEffect(() => {
    if (resource !== "articles" || !showForm || !articleSlug) {
      setSlugCheck(null);
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(articleSlug) || articleSlug.length < 2) {
      setSlugCheck({ state: "invalid" });
      return;
    }
    setSlugCheck({ state: "checking" });
    let cancelled = false;
    const timer = setTimeout(() => {
      crud
        .checkArticleSlug(articleSlug, editing?.id)
        .then((r) => {
          if (!cancelled)
            setSlugCheck(
              r.available
                ? { state: "available" }
                : { state: "taken", suggestion: r.suggestion },
            );
        })
        .catch(() => { if (!cancelled) setSlugCheck(null); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [resource, showForm, articleSlug, editing?.id]);

  useEffect(() => {
    const needs = new Set(fields.map((field) => field.kind));
    if (needs.has("category") || needs.has("categories")) {
      void crud
        .list("categories")
        .then((data) => {
          setCategoryRows(data.items);
          setCategories(
            data.items.map((row) => ({
              id: row.id,
              label: String(row.name ?? row.slug ?? row.id),
            })),
          );
        })
        .catch(() => setMessage("دریافت دسته‌بندی‌ها ناموفق بود."));
    }
    if (needs.has("city")) {
      void crud
        .list("cities")
        .then((data) =>
          setCities(
            data.items.map((row) => ({
              id: row.id,
              label: `${String(row.province ?? "")} / ${String(row.name ?? "")}`,
            })),
          ),
        )
        .catch(() => setMessage("دریافت شهرها ناموفق بود."));
    }
    if (needs.has("cover") || needs.has("attributeCover")) {
      void crud
        .list("media")
        .then((data) => setMedia(data.items))
        .catch(() => setMessage("دریافت رسانه‌ها ناموفق بود."));
    }
  }, [resource, fields]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await crud.list(
        `listings?limit=50&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setItems((current) => [...current, ...data.items]);
      setNextCursor(data.nextCursor ?? null);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "دریافت ادامه فهرست ناموفق بود.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  function startEdit(row: Row) {
    setEditing(row);
    const next: Record<string, string | boolean> = { ...defaults };
    for (const field of fields) {
      if (field.kind === "attributes") continue;
      const value = row[field.key];
      next[field.key] =
        field.kind === "checkbox"
          ? Boolean(value)
          : value === null || value === undefined
            ? ""
            : String(value).slice(0, field.kind === "date" ? 10 : undefined);
    }
    if (resource === "articles") {
      const ids = Array.isArray(row.categoryIds)
        ? row.categoryIds.map(String)
        : row.categoryId
          ? [String(row.categoryId)]
          : [];
      next.categoryIds = ids.join(",");
      if (next.bodyFormat !== "html") {
        next.body = renderMarkdown(String(next.body ?? ""));
        next.bodyFormat = "html";
      }
      setShowForm(true);
    }
    setValues(next);
    setFaqRows(Array.isArray(row.faqs) ? (row.faqs as {question:string;answer:string}[]).map(f=>({question:String(f.question??""),answer:String(f.answer??"")})) : []);
    const attrs =
      row.attributes && typeof row.attributes === "object"
        ? (row.attributes as Record<string, unknown>)
        : {};
    for (const field of fields) {
      if (field.kind === "attributeCover") {
        next[field.key] = String(attrs[field.key] ?? "");
      }
    }
    setValues(next);
    setAttributeRows(
      Object.entries(attrs)
        .filter(([key]) => key !== "screenshotMediaId")
        .map(([key, value]) => ({
          key,
          value: String(value ?? ""),
        })),
    );
  }

  function resetForm() {
    setEditing(null);
    setValues(defaults);
    setAttributeRows([]); setFaqRows([]);
    if (resource === "articles") setShowForm(false);
  }
  function startCreate() {
    setEditing(null);
    setValues({ ...defaults, bodyFormat: "html", body: "" });
    setAttributeRows([]); setFaqRows([]);
    setMessage(null);
    setShowForm(true);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const body = cleanBody(fields, values);
      if (resource === "listings") {
        if (listingType) body.type = listingType;
        if (body.type === "tool") body.cityId = null;
        body.attributes = Object.fromEntries(
          attributeRows
            .filter(
              (row) =>
                row.key.trim() !== "" && row.key.trim() !== "screenshotMediaId",
            )
            .map((row) => [row.key.trim(), row.value]),
        );
        // Screenshot lives in attributes.screenshotMediaId (no column /
        // migration); the picker above is its only editor.
        const screenshotId = String(values.screenshotMediaId ?? "").trim();
        if (screenshotId) {
          (body.attributes as Record<string, string>).screenshotMediaId =
            screenshotId;
        }
      }
      if (resource === "articles") {
        const ids = String(values.categoryIds ?? "").split(",").map((x) => x.trim()).filter(Boolean);
        body.categoryIds = ids;
        body.categoryId = ids[0] ?? null;
      }
      if (resource === "articles") body.faqs = faqRows.filter(f=>f.question.trim()&&f.answer.trim()).map((f,i)=>({question:f.question.trim(),answer:f.answer.trim(),sortOrder:i}));
      if (editing) await crud.update(resource, editing.id, body);
      else await crud.create(resource, body);
      resetForm();
      await load();
      setMessage("ذخیره شد. برای دیده شدن روی سایت عمومی، انتشار را بزن.");
    } catch (error) {
      if (resource === "articles" && error instanceof ApiError && error.suggestion) {
        setValues((v) => ({ ...v, slug: error.suggestion as string }));
        setMessage(
          `این اسلاگ قبلاً استفاده شده بود. اسلاگ آزاد «${error.suggestion}» خودکار جایگزین شد؛ دوباره ذخیره را بزن.`,
        );
      } else {
        setMessage(error instanceof Error ? error.message : "ذخیره ناموفق بود.");
      }
    } finally {
      setBusy(false);
    }
  }

  const isTool = resource === "listings" && values.type === "tool";

  return (
    <>
      <h1 className="text-h1 font-bold">{title}</h1>
      {resource === "listings" && (
        <p className="mt-2 text-body-sm text-muted">
          {listingType === "tool"
            ? "هر محصول یک رکورد دارد: هم ابزار معروف (مثل Notion) و هم جایگزین ایرانی یا متن‌بازش. لوگو را از کتابخانه رسانه انتخاب کن. بعد از ذخیره، روی ویرایش همان ابزار بزن تا پروفایل (ایرانی/متن‌باز، لایسنس، مدل قیمت) و رابطه جایگزینی را زیر فرم اصلی ثبت کنی؛ کارت فقط وقتی روی صفحه جایگزین‌ها می‌آید که رابطه‌اش منتشر شده باشد."
            : "برای پروفایل، منابع و جایگزین‌های یک ابزار، روی ویرایش همان ابزار بزن؛ فرم‌های تخصصی زیر فرم اصلی می‌آیند."}
        </p>
      )}
      {resource === "articles" && !showForm && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-muted">
            {items.length.toLocaleString("fa-IR")} مقاله. برای ساخت مقاله تازه روی دکمه بزن.
          </p>
          <Button variant="primary" className="h-11 px-5" onPress={startCreate}>
            + افزودن مقاله
          </Button>
        </div>
      )}
      {resource === "articles" && showForm && (
        <div className="mt-4">
          <Button className="h-11" onPress={resetForm}>← بازگشت به فهرست مقاله‌ها</Button>
        </div>
      )}
      <div className={`mt-6 grid gap-6 ${resource === "articles" ? "" : "xl:grid-cols-[1fr_420px]"}`}>
        {!(resource === "articles" && showForm) && (
        <div>
          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full min-w-[520px] text-body-sm">
              <thead className="bg-surface-2 text-right">
                <tr>
                  <th className="px-4 py-3 font-semibold">نام</th>
                  <th className="px-4 py-3 font-semibold">اسلاگ</th>
                  <th className="px-4 py-3 font-semibold">وضعیت</th>
                  <th className="px-4 py-3 font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-4 py-3 font-semibold">
                      {String(row[nameKey] ?? "")}
                    </td>
                    <td className="px-4 py-3" dir="ltr">
                      {String(row.slug ?? row.fromPath ?? "")}
                    </td>
                    <td className="px-4 py-3">
                      <Chip size="sm" variant="soft">
                        {String(row.status ?? "")}
                      </Chip>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <Button size="sm" onPress={() => startEdit(row)}>
                          ویرایش
                        </Button>
                        <Button
                          size="sm"
                          variant="danger-soft"
                          onPress={() => {
                            if (!confirm("حذف شود؟")) return;
                            void crud
                              .remove(resource, row.id)
                              .then(load)
                              .catch((error: unknown) =>
                                setMessage(
                                  error instanceof Error
                                    ? `حذف ناموفق بود: ${error.message}`
                                    : "حذف ناموفق بود.",
                                ),
                              );
                          }}
                        >
                          حذف
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && !loadError && items.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-10 text-center text-muted"
                    >
                      هنوز موردی ثبت نشده است.
                    </td>
                  </tr>
                )}
                {loading && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-10 text-center text-muted"
                    >
                      در حال دریافت...
                    </td>
                  </tr>
                )}
                {loadError && (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center">
                      <p role="alert" className="font-semibold text-danger">
                        دریافت فهرست ناموفق بود: {loadError}
                      </p>
                      <Button
                        size="sm"
                        className="mt-3"
                        onPress={() => void load()}
                      >
                        تلاش دوباره
                      </Button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {resource === "listings" && nextCursor && (
            <Button
              className="mt-4 h-11"
              isDisabled={loadingMore}
              onPress={() => void loadMore()}
            >
              {loadingMore ? "در حال دریافت..." : "نمایش موارد بیشتر"}
            </Button>
          )}
        </div>

        )}
        {!(resource === "articles" && !showForm) && (
        <form
          onSubmit={submit}
          className="h-fit rounded-xl border border-border bg-surface p-5"
        >
          <h2 className="text-h3 font-semibold">
            {editing ? "ویرایش" : "افزودن تازه"}
          </h2>
          <div className={resource === "articles" ? "mt-4 grid gap-3 md:grid-cols-2 [&>*:has(.article-editor-content)]:md:col-span-2" : "mt-4 space-y-3"}>
            {fields.map((field) => {
              if (field.kind === "city" && isTool) return null;
              if (field.kind === "attributeCover" && !isTool) return null;
              if (resource === "articles" && field.key === "bodyFormat") return null;
              return (
                <div key={field.key}>
                  <label
                    htmlFor={`${resource}-${field.key}`}
                    className="text-body-sm font-semibold"
                  >
                    {field.label}
                    {field.charLimit ? (
                      <span className={`ms-2 text-xs font-normal ${[...String(values[field.key] ?? "")].length > field.charLimit ? "text-red-500" : "text-muted"}`}>
                        {[...String(values[field.key] ?? "")].length.toLocaleString("fa-IR")} از {field.charLimit.toLocaleString("fa-IR")} کاراکتر
                      </span>
                    ) : null}
                  </label>
                  {field.kind === "categories" ? (
                    <MultiCategoryPicker
                      categories={categoryRows}
                      value={String(values[field.key] ?? "").split(",").map((x) => x.trim()).filter(Boolean)}
                      onChange={(ids) => setValues({ ...values, [field.key]: ids.join(",") })}
                      onCreated={(row) => {
                        setCategoryRows((rows) => [...rows, row]);
                        setCategories((rows) => [...rows, { id: row.id, label: String(row.name ?? row.slug ?? row.id) }]);
                      }}
                    />
                  ) : field.kind === "category" ? (
                    <SearchableSelect
                      id={`${resource}-${field.key}`}
                      label={field.label}
                      options={categories.filter(
                        (option) => option.id !== editing?.id,
                      )}
                      value={String(values[field.key] ?? "")}
                      onChange={(id) =>
                        setValues({ ...values, [field.key]: id })
                      }
                    />
                  ) : field.kind === "city" ? (
                    <SearchableSelect
                      id={`${resource}-${field.key}`}
                      label={field.label}
                      options={cities}
                      value={String(values[field.key] ?? "")}
                      onChange={(id) =>
                        setValues({ ...values, [field.key]: id })
                      }
                    />
                  ) : field.kind === "cover" || field.kind === "attributeCover" ? (
                    <CoverPicker
                      media={media}
                      value={String(values[field.key] ?? "")}
                      emptyLabel={
                        field.kind === "attributeCover"
                          ? "بدون اسکرین‌شات"
                          : undefined
                      }
                      onChange={(id) =>
                        setValues({ ...values, [field.key]: id })
                      }
                    />
                  ) : field.kind === "attributes" ? (
                    <AttributesEditor
                      rows={attributeRows}
                      onChange={setAttributeRows}
                    />
                  ) : field.kind === "markdown" ? (
                    resource === "articles" ? (
                      <ArticleEditor
                        key={editing?.id ?? "new"}
                        value={String(values[field.key] ?? "")}
                        media={media}
                        onChange={(html) =>
                          setValues((v) => ({ ...v, [field.key]: html, bodyFormat: "html" }))
                        }
                      />
                    ) : (
                      <textarea
                        id={`${resource}-${field.key}`}
                        required={field.required}
                        rows={12}
                        value={String(values[field.key] ?? "")}
                        onChange={(e) =>
                          setValues({ ...values, [field.key]: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-border bg-field px-3 py-2 text-body-sm"
                      />
                    )
                  ) : field.kind === "textarea" ? (
                    <textarea
                      id={`${resource}-${field.key}`}
                      required={field.required}
                      rows={3}
                      value={String(values[field.key] ?? "")}
                      onChange={(e) =>
                        setValues({ ...values, [field.key]: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-border bg-field px-3 py-2 text-body-sm"
                    />
                  ) : field.kind === "select" ? (
                    <select
                      id={`${resource}-${field.key}`}
                      value={String(values[field.key] ?? "")}
                      onChange={(e) =>
                        setValues({ ...values, [field.key]: e.target.value })
                      }
                      className={inputClass}
                    >
                      {field.options?.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : field.kind === "checkbox" ? (
                    <input
                      id={`${resource}-${field.key}`}
                      type="checkbox"
                      checked={Boolean(values[field.key])}
                      onChange={(e) =>
                        setValues({ ...values, [field.key]: e.target.checked })
                      }
                      className="ms-2 h-5 w-5 align-middle"
                    />
                  ) : (
                    <input
                      id={`${resource}-${field.key}`}
                      type={
                        field.kind === "number"
                          ? "number"
                          : field.kind === "date"
                            ? "date"
                            : "text"
                      }
                      required={field.required}
                      dir={field.dir}
                      value={String(values[field.key] ?? "")}
                      onChange={(e) =>
                        setValues({ ...values, [field.key]: e.target.value })
                      }
                      className={inputClass}
                    />
                  )}
                  {resource === "articles" && field.key === "slug" && slugCheck && (
                    <p role="status" className="mt-1.5 text-caption">
                      {slugCheck.state === "checking" && <span className="text-muted">در حال بررسی آزاد بودن اسلاگ...</span>}
                      {slugCheck.state === "available" && <span className="font-semibold text-green-700">این اسلاگ آزاد است.</span>}
                      {slugCheck.state === "invalid" && <span className="font-semibold text-red-700">اسلاگ باید فقط حروف کوچک انگلیسی، عدد و خط تیره داشته باشد.</span>}
                      {slugCheck.state === "taken" && (
                        <span className="font-semibold text-red-700">
                          این اسلاگ قبلاً برای مقاله دیگری استفاده شده است.{" "}
                          {slugCheck.suggestion && (
                            <button type="button" className="underline"
                              onClick={() => setValues((v) => ({ ...v, slug: slugCheck.suggestion as string }))}>
                              استفاده از اسلاگ آزاد: <span dir="ltr">{slugCheck.suggestion}</span>
                            </button>
                          )}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {resource === "articles" && (
            <section className="mt-6 rounded-xl border border-border bg-surface-2 p-4">
              <div className="flex items-center justify-between gap-3"><h3 className="font-bold">سوالات متداول</h3><Button size="sm" onPress={()=>setFaqRows([...faqRows,{question:"",answer:""}])}>+ افزودن سوال</Button></div>
              <p className="mt-2 text-body-sm text-muted">اگر سوالی نباشد، این بخش در مقاله نمایش داده نمی‌شود.</p>
              <div className="mt-4 space-y-4">{faqRows.map((f,i)=>(
                <div key={i} className="rounded-lg border border-border bg-surface p-3">
                  <input aria-label="سوال" placeholder="سوال" value={f.question} onChange={e=>setFaqRows(faqRows.map((r,j)=>j===i?{...r,question:e.target.value}:r))} className={inputClass}/>
                  <textarea aria-label="پاسخ" placeholder="پاسخ" rows={3} value={f.answer} onChange={e=>setFaqRows(faqRows.map((r,j)=>j===i?{...r,answer:e.target.value}:r))} className="mt-2 w-full rounded-lg border border-border bg-field px-3 py-2 text-body-sm"/>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" isDisabled={i===0} onPress={()=>{const a=[...faqRows];const [x]=a.splice(i,1);a.splice(i-1,0,x!);setFaqRows(a);}}>بالا</Button>
                    <Button size="sm" isDisabled={i===faqRows.length-1} onPress={()=>{const a=[...faqRows];const [x]=a.splice(i,1);a.splice(i+1,0,x!);setFaqRows(a);}}>پایین</Button>
                    <Button size="sm" onPress={()=>setFaqRows(faqRows.filter((_,j)=>j!==i))}>حذف</Button>
                  </div>
                </div>))}</div>
            </section>
          )}
          <div className="mt-5 flex gap-2">
            <Button
              type="submit"
              variant="primary"
              isDisabled={busy || (resource === "articles" && slugCheck !== null && slugCheck.state !== "available")}
              className="h-11"
            >
              {busy ? "در حال ذخیره..." : "ذخیره"}
            </Button>
            {(editing || resource === "articles") && (
              <Button className="h-11" onPress={resetForm}>
                {resource === "articles" ? "بازگشت به فهرست" : "لغو ویرایش"}
              </Button>
            )}
          </div>
          {message && (
            <p role="status" className="mt-4 text-body-sm">
              {message}
            </p>
          )}
        </form>
        )}
      </div>
      {resource === "listings" && editing && editing.type === "tool" && (
        <ToolAdminPanel
          key={editing.id}
          toolId={editing.id}
          toolName={String(editing.name ?? "")}
        />
      )}
      {resource === "articles" && !showForm && message && (
        <p role="status" className="mt-4 text-body-sm">{message}</p>
      )}
    </>
  );
}

export function MediaPage() {
  const [items, setItems] = useState<Row[]>([]);
  const [altText, setAltText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setItems((await crud.list("media")).items);
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "دریافت رسانه‌ها ناموفق بود.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <h1 className="text-h1 font-bold">کتابخانه رسانه</h1>
      <section className="mt-6 rounded-xl border border-border bg-surface p-6">
        <p className="text-body-sm text-muted">
          فقط JPEG و PNG و WebP و AVIF تا 8 مگابایت. امضای واقعی فایل بررسی
          می‌شود.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="media-alt" className="text-body-sm font-semibold">
              متن جایگزین
            </label>
            <input
              id="media-alt"
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              className={inputClass}
            />
          </div>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            aria-label="انتخاب تصویر"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void crud
                .uploadMedia(file, altText)
                .then(async () => {
                  setMessage("تصویر آپلود شد.");
                  await load();
                })
                .catch((error: unknown) =>
                  setMessage(
                    error instanceof Error
                      ? error.message
                      : "آپلود ناموفق بود.",
                  ),
                );
            }}
          />
        </div>
        {message && (
          <p role="status" className="mt-4 text-body-sm">
            {message}
          </p>
        )}
      </section>
      {loading && (
        <p className="mt-6 text-body-sm text-muted">در حال دریافت...</p>
      )}
      {loadError && (
        <p role="alert" className="mt-6 text-body-sm font-semibold text-danger">
          دریافت رسانه‌ها ناموفق بود: {loadError}
        </p>
      )}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((row) => (
          <section
            key={row.id}
            className="rounded-xl border border-border bg-surface p-5"
          >
            <img
              src={`/api/admin/media/${row.id}/file`}
              alt={String(row.altText ?? "")}
              loading="lazy"
              className="aspect-video w-full rounded-lg border border-border bg-surface-2 object-cover"
            />
            <p className="mt-3 font-semibold">{String(row.filename ?? "")}</p>
            <p className="mt-1 text-caption text-muted" dir="ltr">
              {String(row.mimeType ?? "")} · {String(row.sizeBytes ?? "")} bytes
            </p>
            <label
              htmlFor={`alt-${row.id}`}
              className="mt-3 block text-body-sm font-semibold"
            >
              متن جایگزین
            </label>
            <input
              id={`alt-${row.id}`}
              value={altDrafts[row.id] ?? String(row.altText ?? "")}
              onChange={(e) =>
                setAltDrafts({ ...altDrafts, [row.id]: e.target.value })
              }
              className={inputClass}
            />
            <div className="mt-3 flex gap-2">
              <Button
                size="sm"
                onPress={() => {
                  void crud
                    .update("media", row.id, {
                      altText: (altDrafts[row.id] ?? "").trim() || null,
                    })
                    .then(async () => {
                      setMessage("متن جایگزین ذخیره شد.");
                      await load();
                    })
                    .catch((error: unknown) =>
                      setMessage(
                        error instanceof Error
                          ? `ذخیره متن جایگزین ناموفق بود: ${error.message}`
                          : "ذخیره متن جایگزین ناموفق بود.",
                      ),
                    );
                }}
              >
                ذخیره متن
              </Button>
              <Button
                size="sm"
                variant="danger-soft"
                onPress={() => {
                  if (!confirm("تصویر حذف شود؟")) return;
                  void crud
                    .remove("media", row.id)
                    .then(async () => {
                      setMessage("تصویر حذف شد.");
                      await load();
                    })
                    .catch((error: unknown) =>
                      setMessage(
                        error instanceof Error
                          ? `حذف تصویر ناموفق بود: ${error.message}`
                          : "حذف تصویر ناموفق بود.",
                      ),
                    );
                }}
              >
                حذف
              </Button>
            </div>
          </section>
        ))}
        {!loading && !loadError && items.length === 0 && (
          <p className="text-body-sm text-muted">هنوز تصویری آپلود نشده است.</p>
        )}
      </div>
    </>
  );
}

export function RedirectsPage() {
  const [items, setItems] = useState<Row[]>([]);
  const [fromPath, setFromPath] = useState("");
  const [toPath, setToPath] = useState("");
  const [statusCode, setStatusCode] = useState("301");
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setItems((await crud.list("redirects")).items);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "دریافت ریدایرکت‌ها ناموفق بود.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <h1 className="text-h1 font-bold">ریدایرکت‌ها</h1>
      <form
        className="mt-6 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-6"
        onSubmit={(event) => {
          event.preventDefault();
          void crud
            .create("redirects", {
              fromPath,
              toPath,
              statusCode: Number(statusCode),
            })
            .then(async () => {
              setFromPath("");
              setToPath("");
              setMessage(
                "ریدایرکت ثبت شد. با انتشار بعدی روی سایت اعمال می‌شود.",
              );
              await load();
            })
            .catch((error: unknown) =>
              setMessage(
                error instanceof Error ? error.message : "ثبت ناموفق بود.",
              ),
            );
        }}
      >
        <div>
          <label htmlFor="red-from" className="text-body-sm font-semibold">
            از مسیر
          </label>
          <input
            id="red-from"
            required
            dir="ltr"
            placeholder="/old-path/"
            value={fromPath}
            onChange={(e) => setFromPath(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="red-to" className="text-body-sm font-semibold">
            به مسیر یا آدرس
          </label>
          <input
            id="red-to"
            required
            dir="ltr"
            placeholder="/new-path/"
            value={toPath}
            onChange={(e) => setToPath(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="red-code" className="text-body-sm font-semibold">
            کد وضعیت
          </label>
          <select
            id="red-code"
            value={statusCode}
            onChange={(e) => setStatusCode(e.target.value)}
            className={inputClass}
          >
            {[301, 302, 307, 308].map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="primary" className="h-11">
          افزودن ریدایرکت
        </Button>
        {message && (
          <p role="status" className="w-full text-body-sm">
            {message}
          </p>
        )}
      </form>
      <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[560px] text-body-sm">
          <thead className="bg-surface-2 text-right">
            <tr>
              <th className="px-4 py-3 font-semibold">از</th>
              <th className="px-4 py-3 font-semibold">به</th>
              <th className="px-4 py-3 font-semibold">کد</th>
              <th className="px-4 py-3 font-semibold">عملیات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-4 py-3" dir="ltr">
                  {String(row.fromPath)}
                </td>
                <td className="px-4 py-3" dir="ltr">
                  {String(row.toPath)}
                </td>
                <td className="px-4 py-3">{String(row.statusCode)}</td>
                <td className="px-4 py-3">
                  <Button
                    size="sm"
                    variant="danger-soft"
                    onPress={() => {
                      if (!confirm("ریدایرکت حذف شود؟")) return;
                      void crud
                        .remove("redirects", row.id)
                        .then(load)
                        .catch((error: unknown) =>
                          setMessage(
                            error instanceof Error
                              ? `حذف ریدایرکت ناموفق بود: ${error.message}`
                              : "حذف ریدایرکت ناموفق بود.",
                          ),
                        );
                    }}
                  >
                    حذف
                  </Button>
                </td>
              </tr>
            ))}
            {loading && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-muted">
                  در حال دریافت...
                </td>
              </tr>
            )}
            {loadError && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center">
                  <p role="alert" className="font-semibold text-danger">
                    دریافت ریدایرکت‌ها ناموفق بود: {loadError}
                  </p>
                </td>
              </tr>
            )}
            {!loading && !loadError && items.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-muted">
                  هنوز ریدایرکتی ثبت نشده است.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SearchSynonymsPage() {
  const [items, setItems] = useState<Row[]>([]);
  const [term, setTerm] = useState("");
  const [synonyms, setSynonyms] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setItems((await crud.list("search-synonyms")).items);
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "دریافت مترادف‌ها ناموفق بود.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const reset = () => {
    setTerm("");
    setSynonyms("");
    setEditingId(null);
  };
  return (
    <>
      <h1 className="text-h1 font-bold">مترادف‌های جستجو</h1>
      <p className="mt-2 max-w-2xl text-body-sm text-muted">
        هر گروه یعنی جستجوی هرکدام از این کلمه‌ها، بقیه را هم پیدا می‌کند؛ مثلا
        «قهوه‌خانه» نتیجه‌های «کافه» را می‌آورد. تغییرات با انتشار بعدی روی
        سایت اعمال می‌شود.
      </p>
      <form
        className="mt-6 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-6"
        onSubmit={(event) => {
          event.preventDefault();
          const body = {
            term: term.trim(),
            synonyms: synonyms
              .split(/[،,]/)
              .map((value) => value.trim())
              .filter(Boolean),
          };
          const action = editingId
            ? crud.update("search-synonyms", editingId, body)
            : crud.create("search-synonyms", body);
          void action
            .then(async () => {
              reset();
              setMessage("مترادف ذخیره شد. با انتشار بعدی روی سایت اعمال می‌شود.");
              await load();
            })
            .catch((error: unknown) =>
              setMessage(
                error instanceof Error ? error.message : "ذخیره ناموفق بود.",
              ),
            );
        }}
      >
        <div>
          <label htmlFor="syn-term" className="text-body-sm font-semibold">
            کلمه اصلی
          </label>
          <input
            id="syn-term"
            required
            placeholder="کافه"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="min-w-64 flex-1">
          <label htmlFor="syn-words" className="text-body-sm font-semibold">
            مترادف‌ها (با ویرگول جدا کن)
          </label>
          <input
            id="syn-words"
            required
            placeholder="قهوه‌خانه، کافی‌شاپ"
            value={synonyms}
            onChange={(e) => setSynonyms(e.target.value)}
            className={inputClass}
          />
        </div>
        <Button type="submit" variant="primary" className="h-11">
          {editingId ? "ذخیره ویرایش" : "افزودن مترادف"}
        </Button>
        {editingId && (
          <Button type="button" className="h-11" onPress={reset}>
            انصراف
          </Button>
        )}
        {message && (
          <p role="status" className="w-full text-body-sm">
            {message}
          </p>
        )}
      </form>
      <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[560px] text-body-sm">
          <thead className="bg-surface-2 text-right">
            <tr>
              <th className="px-4 py-3 font-semibold">کلمه اصلی</th>
              <th className="px-4 py-3 font-semibold">مترادف‌ها</th>
              <th className="px-4 py-3 font-semibold">عملیات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-4 py-3 font-semibold">{String(row.term)}</td>
                <td className="px-4 py-3">
                  {Array.isArray(row.synonyms)
                    ? row.synonyms.join("، ")
                    : String(row.synonyms ?? "")}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onPress={() => {
                        setEditingId(row.id);
                        setTerm(String(row.term));
                        setSynonyms(
                          Array.isArray(row.synonyms)
                            ? row.synonyms.join("، ")
                            : "",
                        );
                      }}
                    >
                      ویرایش
                    </Button>
                    <Button
                      size="sm"
                      variant="danger-soft"
                      onPress={() => {
                        if (!confirm("این گروه مترادف حذف شود؟")) return;
                        void crud
                          .remove("search-synonyms", row.id)
                          .then(load)
                          .catch((error: unknown) =>
                            setMessage(
                              error instanceof Error
                                ? `حذف ناموفق بود: ${error.message}`
                                : "حذف ناموفق بود.",
                            ),
                          );
                      }}
                    >
                      حذف
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {loading && (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-muted">
                  در حال دریافت...
                </td>
              </tr>
            )}
            {loadError && (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center">
                  <p role="alert" className="font-semibold text-danger">
                    دریافت مترادف‌ها ناموفق بود: {loadError}
                  </p>
                </td>
              </tr>
            )}
            {!loading && !loadError && items.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-muted">
                  هنوز مترادفی ثبت نشده است.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function PublishHistory({ refreshKey = "" }: { refreshKey?: string }) {
  const [items, setItems] = useState<PublishRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      crud
        .publishHistory()
        .then((data) => {
          if (!cancelled) setItems(data.items);
        })
        .catch((err: unknown) => {
          if (!cancelled)
            setError(
              err instanceof Error
                ? err.message
                : "دریافت تاریخچه انتشار ناموفق بود.",
            );
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    void load();
    // Keep refreshing while any run is active so the callback result
    // appears without a manual page reload.
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [refreshKey]);
  return (
    <section className="mt-6 rounded-xl border border-border bg-surface p-6">
      <h2 className="text-h3 font-semibold">تاریخچه انتشار</h2>
      {loading && (
        <p className="mt-3 text-body-sm text-muted">در حال دریافت...</p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-body-sm font-semibold text-danger">
          دریافت تاریخچه انتشار ناموفق بود: {error}
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <p className="mt-3 text-body-sm text-muted">
          هنوز انتشاری انجام نشده است.
        </p>
      )}
      <ul className="mt-4 space-y-3 text-body-sm">
        {items.map((run) => (
          <li key={run.id} className="flex flex-wrap items-center gap-3">
            <Chip
              size="sm"
              variant="soft"
              color={
                run.status === "succeeded"
                  ? "success"
                  : run.status === "failed"
                    ? "danger"
                    : "default"
              }
            >
              {run.status}
            </Chip>
            <span dir="ltr">{run.requestedAt}</span>
            {run.finishedAt && <span dir="ltr">→ {run.finishedAt}</span>}
            {run.detail && <span className="text-muted">{run.detail}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

const reviewStatusLabels: Record<AdminReview["status"], string> = {
  pending: "در انتظار تایید",
  approved: "تاییدشده",
  rejected: "ردشده",
};

export function ReviewsPage() {
  const [mode, setMode] = useState<"reviews" | "comments" | "qa">("comments");
  const [filter, setFilter] = useState<string>("pending");
  const [items, setItems] = useState<AdminReview[]>([]);
  const [comments, setComments] = useState<AdminArticleComment[]>([]);
  const [qaItems, setQaItems] = useState<AdminToolQa[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      if (mode === "reviews") {
        const { items: rows } = await reviewsApi.list(filter || undefined);
        setItems(rows);
      } else if (mode === "qa") {
        const { items: rows } = await toolQaApi.list(filter || undefined);
        setQaItems(rows);
      } else {
        const { items: rows } = await articleCommentsApi.list(
          filter || undefined,
        );
        setComments(rows);
        // Seed reply drafts from saved replies without wiping drafts
        // typed for other comments in this session.
        setReplyDrafts((previous) => {
          const next = { ...previous };
          for (const row of rows) {
            if (!(row.id in next)) next[row.id] = row.adminReply ?? "";
          }
          return next;
        });
      }
      setError(null);
    } catch {
      setError("دریافت نظرها ناموفق بود. صفحه را تازه کن.");
    }
  }, [mode, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, action: () => Promise<unknown>) {
    setBusyId(id);
    try {
      await action();
      await load();
    } catch {
      setError("انجام عملیات ناموفق بود. دوباره تلاش کن.");
    } finally {
      setBusyId(null);
    }
  }

  const isEmpty = mode === "reviews" ? items.length === 0 : mode === "qa" ? qaItems.length === 0 : comments.length === 0;

  return (
    <>
      <h1 className="text-h1 font-bold">دیدگاه‌های مقاله‌ها</h1>
      <p className="mt-2 text-body-sm text-muted">
        نظرها و دیدگاه‌های مقاله‌ها فقط بعد از تایید تو منتشر می‌شوند و در
        انتشار بعدی روی سایت عمومی دیده می‌شوند.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {[
          { value: "comments" as const, label: "دیدگاه‌های مقاله‌ها" },
          { value: "qa" as const, label: "پرسش‌های ابزارها" },
        ].map((option) => (
          <Button
            key={option.value}
            variant={mode === option.value ? "primary" : "secondary"}
            className="h-11"
            onPress={() => setMode(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {[
          { value: "pending", label: "در انتظار تایید" },
          { value: "approved", label: "تاییدشده" },
          { value: "rejected", label: "ردشده" },
          { value: "", label: "همه" },
        ].map((option) => (
          <Button
            key={option.value || "all"}
            variant={filter === option.value ? "primary" : "secondary"}
            className="h-11"
            onPress={() => setFilter(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-4 text-body-sm font-semibold text-danger">
          {error}
        </p>
      )}
      {isEmpty ? (
        <section className="mt-6 rounded-xl border border-dashed border-border bg-surface p-8 text-center">
          <p className="text-body-sm text-muted">
            {mode === "reviews"
              ? "نظری در این وضعیت نیست."
              : mode === "qa"
                ? "پرسشی در این وضعیت نیست."
                : "دیدگاهی در این وضعیت نیست."}
          </p>
        </section>
      ) : mode === "reviews" ? (
        <ul className="mt-6 space-y-4">
          {items.map((review) => (
            <li
              key={review.id}
              className="rounded-xl border border-border bg-surface p-5"
            >
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-semibold">{review.listingName}</p>
                <Chip size="sm" variant="soft">
                  {reviewStatusLabels[review.status]}
                </Chip>
                <span dir="ltr" className="text-accent-text">
                  {"★".repeat(review.rating)}
                  {"☆".repeat(5 - review.rating)}
                </span>
              </div>
              <p className="mt-2 text-body-sm text-muted">
                {review.authorName} ·{" "}
                <span dir="ltr">{review.authorEmail}</span> ·{" "}
                <span dir="ltr">{review.createdAt}</span>
              </p>
              <p className="mt-3 text-body">{review.body}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {review.status !== "approved" && (
                  <Button
                    variant="primary"
                    className="h-11"
                    isDisabled={busyId === review.id}
                    onPress={() =>
                      void act(review.id, () =>
                        reviewsApi.moderate(review.id, "approved"),
                      )
                    }
                  >
                    تایید
                  </Button>
                )}
                {review.status !== "rejected" && (
                  <Button
                    variant="secondary"
                    className="h-11"
                    isDisabled={busyId === review.id}
                    onPress={() =>
                      void act(review.id, () =>
                        reviewsApi.moderate(review.id, "rejected"),
                      )
                    }
                  >
                    رد
                  </Button>
                )}
                <Button
                  variant="secondary"
                  className="h-11"
                  isDisabled={busyId === review.id}
                  onPress={() => {
                    if (window.confirm("این نظر حذف شود؟")) {
                      void act(review.id, () => reviewsApi.remove(review.id));
                    }
                  }}
                >
                  حذف
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : mode === "qa" ? (
        <ul className="mt-6 space-y-4">
          {qaItems.map((qa) => (
            <li
              key={qa.id}
              className="rounded-xl border border-border bg-surface p-5"
            >
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-semibold">{qa.listingName}</p>
                <Chip size="sm" variant="soft">
                  {qa.pageType === "alternatives"
                    ? "صفحه جایگزین‌ها"
                    : "صفحه ابزار"}
                </Chip>
                <Chip size="sm" variant="soft">
                  {reviewStatusLabels[qa.status]}
                </Chip>
                <span dir="ltr" className="text-body-sm text-muted">
                  {qa.pageType === "alternatives"
                    ? `/tools/${qa.listingSlug}/alternatives/`
                    : `/tools/${qa.listingSlug}/`}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-body-sm text-muted">
                {qa.authorImage && (
                  <img
                    src={qa.authorImage}
                    alt=""
                    className="h-8 w-8 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                )}
                <span>
                  {qa.authorName} · <span dir="ltr">{qa.authorEmail}</span> ·{" "}
                  <span dir="ltr">{qa.createdAt}</span>
                </span>
              </div>
              {qa.parentBody && (
                <p className="mt-3 rounded-lg bg-surface-2 p-3 text-body-sm text-muted">
                  در پاسخ به {qa.parentDisplayName}: {qa.parentBody}
                </p>
              )}
              <p className="mt-3 text-body">{qa.body}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {qa.status !== "approved" && (
                  <Button
                    variant="primary"
                    className="h-11"
                    isDisabled={busyId === qa.id}
                    onPress={() =>
                      void act(qa.id, () =>
                        toolQaApi.moderate(qa.id, "approved"),
                      )
                    }
                  >
                    تایید
                  </Button>
                )}
                {qa.status !== "rejected" && (
                  <Button
                    variant="secondary"
                    className="h-11"
                    isDisabled={busyId === qa.id}
                    onPress={() =>
                      void act(qa.id, () =>
                        toolQaApi.moderate(qa.id, "rejected"),
                      )
                    }
                  >
                    رد
                  </Button>
                )}
                <Button
                  variant="secondary"
                  className="h-11"
                  isDisabled={busyId === qa.id}
                  onPress={() => {
                    if (window.confirm("این پیام حذف شود؟")) {
                      void act(qa.id, () => toolQaApi.remove(qa.id));
                    }
                  }}
                >
                  حذف
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-6 space-y-4">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className="rounded-xl border border-border bg-surface p-5"
            >
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-semibold">{comment.articleTitle}</p>
                <Chip size="sm" variant="soft">
                  {reviewStatusLabels[comment.status]}
                </Chip>
                <span dir="ltr" className="text-accent-text">
                  {"★".repeat(comment.rating)}
                  {"☆".repeat(5 - comment.rating)}
                </span>
                <span dir="ltr" className="text-body-sm text-muted">
                  /articles/{comment.articleSlug}/
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-body-sm text-muted">
                {comment.authorImage && (
                  <img
                    src={comment.authorImage}
                    alt=""
                    className="h-8 w-8 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                )}
                <span>
                  {comment.authorName} ·{" "}
                  <span dir="ltr">{comment.authorEmail}</span> ·{" "}
                  <span dir="ltr">{comment.createdAt}</span>
                </span>
              </div>
              {comment.displayName !== comment.authorName && (
                <p className="mt-1 text-body-sm text-muted">
                  نام نمایشی: {comment.displayName}
                </p>
              )}
              <p className="mt-3 text-body">{comment.body}</p>
              <label
                htmlFor={`comment-reply-${comment.id}`}
                className="mt-4 block text-body-sm font-semibold"
              >
                پاسخ مدیر
              </label>
              <textarea
                id={`comment-reply-${comment.id}`}
                rows={3}
                value={replyDrafts[comment.id] ?? ""}
                onChange={(event) =>
                  setReplyDrafts((previous) => ({
                    ...previous,
                    [comment.id]: event.target.value,
                  }))
                }
                placeholder="پاسخ عمومی به این دیدگاه (اختیاری)"
                className="mt-1 w-full rounded-lg border border-border bg-field px-3 py-2 text-body-sm"
              />
              {comment.replyAt && (
                <p className="mt-1 text-body-sm text-muted">
                  پاسخ ذخیره‌شده در <span dir="ltr">{comment.replyAt}</span>
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {comment.status !== "approved" && (
                  <Button
                    variant="primary"
                    className="h-11"
                    isDisabled={busyId === comment.id}
                    onPress={() =>
                      void act(comment.id, () =>
                        articleCommentsApi.moderate(comment.id, {
                          status: "approved",
                          adminReply:
                            replyDrafts[comment.id]?.trim() || null,
                        }),
                      )
                    }
                  >
                    تایید
                  </Button>
                )}
                {comment.status !== "rejected" && (
                  <Button
                    variant="secondary"
                    className="h-11"
                    isDisabled={busyId === comment.id}
                    onPress={() =>
                      void act(comment.id, () =>
                        articleCommentsApi.moderate(comment.id, {
                          status: "rejected",
                        }),
                      )
                    }
                  >
                    رد
                  </Button>
                )}
                <Button
                  variant="secondary"
                  className="h-11"
                  isDisabled={busyId === comment.id}
                  onPress={() =>
                    void act(comment.id, () =>
                      articleCommentsApi.moderate(comment.id, {
                        adminReply: replyDrafts[comment.id]?.trim() || null,
                      }),
                    )
                  }
                >
                  ذخیره پاسخ
                </Button>
                <Button
                  variant="secondary"
                  className="h-11"
                  isDisabled={busyId === comment.id}
                  onPress={() => {
                    if (window.confirm("این دیدگاه حذف شود؟")) {
                      void act(comment.id, () =>
                        articleCommentsApi.remove(comment.id),
                      );
                    }
                  }}
                >
                  حذف
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
