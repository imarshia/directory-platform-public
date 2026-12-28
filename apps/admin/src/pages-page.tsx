import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Chip } from "@heroui/react";
import { ExternalLink, Pencil, RotateCcw, Search } from "lucide-react";
import type { SitePage, SitePageType } from "@directory/shared";
import { pagesApi } from "./lib/api";

const TYPE_LABELS: Record<SitePageType, string> = {
  static: "صفحه ثابت",
  section: "بخش اصلی",
  category: "دسته‌بندی",
  article: "مقاله",
  business: "کسب‌وکار",
  tool: "ابزار",
  place: "مکان",
  city: "شهر",
  "tool-alternatives": "جایگزین‌های ابزار",
  pagination: "صفحه‌بندی",
};

const FILTERS: { value: string; label: string }[] = [
  { value: "all", label: "همه" },
  { value: "static", label: "ثابت و بخش‌ها" },
  { value: "category", label: "دسته‌بندی‌ها" },
  { value: "article", label: "مقاله‌ها" },
  { value: "tool", label: "ابزارها" },
  { value: "business", label: "کسب‌وکارها" },
  { value: "place", label: "مکان‌ها" },
  { value: "city", label: "شهرها" },
  { value: "tool-alternatives", label: "جایگزین‌های ابزار" },
  { value: "pagination", label: "صفحه‌بندی" },
  { value: "noindex", label: "نوایندکس‌ها" },
  { value: "custom", label: "سفارشی‌شده‌ها" },
];

interface Draft {
  metaTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  noindex: boolean;
}

const effectiveNoindex = (page: SitePage) =>
  page.override?.noindex ?? page.defaults.noindex;

function draftFrom(page: SitePage): Draft {
  return {
    metaTitle: page.override?.metaTitle ?? page.defaults.metaTitle,
    metaDescription:
      page.override?.metaDescription ?? page.defaults.metaDescription,
    canonicalUrl: page.override?.canonicalUrl ?? page.defaults.canonicalUrl,
    ogTitle: page.override?.ogTitle ?? "",
    ogDescription: page.override?.ogDescription ?? "",
    ogImage: page.override?.ogImage ?? "",
    noindex: effectiveNoindex(page),
  };
}

const inputClass =
  "mt-1 w-full rounded-lg border border-border bg-field px-3 py-2 text-body-sm";

function Field({
  label,
  value,
  onChange,
  max,
  dir,
  textarea,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  dir?: "ltr";
  textarea?: boolean;
  hint?: string;
}) {
  const over = value.length > max;
  return (
    <label className="block">
      <span className="flex items-center justify-between text-body-sm font-semibold">
        {label}
        <span
          className={`text-caption ${over ? "font-bold text-danger" : "text-muted"}`}
          dir="ltr"
        >
          {value.length}/{max}
        </span>
      </span>
      {textarea ? (
        <textarea
          value={value}
          dir={dir}
          rows={3}
          onChange={(e) => onChange(e.target.value)}
          className={inputClass}
        />
      ) : (
        <input
          value={value}
          dir={dir}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputClass} h-11 ${dir === "ltr" ? "text-left" : ""}`}
        />
      )}
      {hint && <span className="mt-1 block text-caption text-muted">{hint}</span>}
    </label>
  );
}

export function PagesPage() {
  const [pages, setPages] = useState<SitePage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { items } = await pagesApi.list();
      setPages(items);
      setError(null);
    } catch {
      setError("دریافت فهرست صفحات ناموفق بود. صفحه را تازه کن.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    if (!pages) return [];
    const q = query.trim();
    return pages.filter((page) => {
      if (filter === "static") {
        if (page.type !== "static" && page.type !== "section") return false;
      } else if (filter === "noindex") {
        if (!effectiveNoindex(page)) return false;
      } else if (filter === "custom") {
        if (!page.override) return false;
      } else if (filter !== "all" && page.type !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        page.label.includes(q) ||
        page.path.includes(q.toLowerCase()) ||
        page.defaults.metaTitle.includes(q)
      );
    });
  }, [pages, query, filter]);

  const dirty = useMemo(() => {
    if (!openPath || !draft || !pages) return false;
    const page = pages.find((p) => p.path === openPath);
    if (!page) return false;
    return JSON.stringify(draft) !== JSON.stringify(draftFrom(page));
  }, [openPath, draft, pages]);

  function openEditor(page: SitePage) {
    if (openPath === page.path) {
      setOpenPath(null);
      setDraft(null);
      return;
    }
    setOpenPath(page.path);
    setDraft(draftFrom(page));
    setNotice(null);
  }

  async function save(page: SitePage) {
    if (!draft) return;
    setSaving(true);
    setNotice(null);
    try {
      // Values equal to the default are stored as null, so the page
      // keeps following its content default instead of freezing here.
      const orNull = (value: string, fallback: string) =>
        value.trim() === "" || value.trim() === fallback ? null : value.trim();
      const { override } = await pagesApi.saveSeo({
        path: page.path,
        metaTitle: orNull(draft.metaTitle, page.defaults.metaTitle),
        metaDescription: orNull(
          draft.metaDescription,
          page.defaults.metaDescription,
        ),
        canonicalUrl: orNull(draft.canonicalUrl, page.defaults.canonicalUrl),
        ogTitle: draft.ogTitle.trim() || null,
        ogDescription: draft.ogDescription.trim() || null,
        ogImage: draft.ogImage.trim() || null,
        noindex:
          draft.noindex === page.defaults.noindex ? null : draft.noindex,
      });
      setPages((current) =>
        (current ?? []).map((p) =>
          p.path === page.path ? { ...p, override } : p,
        ),
      );
      setNotice(
        "ذخیره شد. برای دیده شدن روی سایت، از بخش انتشار پابلیش بزن.",
      );
    } catch {
      setNotice("ذخیره ناموفق بود. مقادیر را بررسی کن و دوباره تلاش کن.");
    } finally {
      setSaving(false);
    }
  }

  async function reset(page: SitePage) {
    setSaving(true);
    setNotice(null);
    try {
      const { override } = await pagesApi.saveSeo({
        path: page.path,
        metaTitle: null,
        metaDescription: null,
        canonicalUrl: null,
        ogTitle: null,
        ogDescription: null,
        ogImage: null,
        noindex: null,
      });
      setPages((current) =>
        (current ?? []).map((p) =>
          p.path === page.path ? { ...p, override } : p,
        ),
      );
      setDraft(draftFrom({ ...page, override }));
      setNotice("به پیش‌فرض برگشت. برای اعمال روی سایت پابلیش بزن.");
    } catch {
      setNotice("بازنشانی ناموفق بود. دوباره تلاش کن.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-w-0">
      <h1 className="text-h1 font-bold">همه صفحات</h1>
      <p className="mt-2 max-w-3xl text-body-sm text-muted">
        همه صفحات سایت اینجاست: صفحه اصلی، صفحه‌های ثابت، دسته‌بندی‌ها،
        مقاله‌ها و بقیه. ایندکس یا نوایندکس بودن، متا تایتل، توضیح متا،
        کنونیکال و اطلاعات اشتراک‌گذاری هر صفحه را از همین‌جا کنترل کن.
        مقداری که دست نزنیش همان پیش‌فرض خود صفحه می‌ماند. بعد از ذخیره،
        برای اعمال روی سایت از بخش انتشار پابلیش بزن.
      </p>

      <div className="mt-6 flex flex-col gap-3">
        <label className="relative block max-w-xl">
          <Search
            size={18}
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو در نام یا آدرس صفحه..."
            className="h-11 w-full rounded-lg border border-border bg-field pr-10 pl-3 text-body-sm"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="فیلتر نوع صفحه">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setFilter(item.value)}
              aria-pressed={filter === item.value}
              className={`h-9 rounded-full border px-3 text-body-sm font-semibold ${
                filter === item.value
                  ? "border-accent bg-accent-soft text-accent-text"
                  : "border-border bg-surface hover:bg-surface-2"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-6 font-semibold text-danger">
          {error}
        </p>
      )}
      {!pages && !error && (
        <p className="mt-6 text-body-sm text-muted">در حال دریافت صفحات...</p>
      )}
      {pages && (
        <p className="mt-4 text-body-sm text-muted">
          {filtered.length} صفحه از {pages.length} صفحه
        </p>
      )}

      <div className="mt-3 grid gap-3">
        {filtered.map((page) => {
          const noindex = effectiveNoindex(page);
          const isOpen = openPath === page.path;
          return (
            <section
              key={page.path}
              className="rounded-xl border border-border bg-surface p-4"
            >
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                  <p className="truncate font-semibold">{page.label}</p>
                  <p className="truncate text-caption text-muted" dir="ltr">
                    {page.path}
                  </p>
                </div>
                <Chip size="sm" variant="soft">
                  {TYPE_LABELS[page.type]}
                </Chip>
                <Chip
                  size="sm"
                  variant="soft"
                  color={noindex ? "danger" : "success"}
                >
                  {noindex ? "نوایندکس" : "ایندکس"}
                </Chip>
                {page.override && (
                  <Chip size="sm" variant="soft" color="warning">
                    سفارشی شده
                  </Chip>
                )}
                {page.status !== "published" && (
                  <Chip size="sm" variant="soft">
                    {page.status === "draft" ? "پیش‌نویس" : "بایگانی"}
                  </Chip>
                )}
                <a
                  href={`https://arshiasdrl.ir${page.path === "/404/" ? "/404" : page.path}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-body-sm font-semibold hover:bg-surface-2"
                >
                  <ExternalLink size={16} aria-hidden />
                  مشاهده صفحه
                </a>
                <Button
                  variant={isOpen ? "primary" : "secondary"}
                  className="h-10"
                  onPress={() => openEditor(page)}
                >
                  <Pencil size={16} aria-hidden />
                  {isOpen ? "بستن" : "ویرایش سئو"}
                </Button>
              </div>
              <p className="mt-2 truncate text-body-sm text-muted">
                {page.override?.metaTitle ?? page.defaults.metaTitle}
              </p>
              {page.note && (
                <p className="mt-1 text-caption text-muted">{page.note}</p>
              )}

              {isOpen && draft && (
                <div className="mt-4 border-t border-border pt-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field
                      label="متا تایتل"
                      value={draft.metaTitle}
                      max={160}
                      onChange={(v) => setDraft({ ...draft, metaTitle: v })}
                    />
                    <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2">
                      <span className="text-body-sm font-semibold">
                        نوایندکس باشد
                        <span className="block text-caption font-normal text-muted">
                          روشن یعنی گوگل این صفحه را ایندکس نکند و از
                          سایت‌مپ حذف شود.
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={draft.noindex}
                        onChange={(e) =>
                          setDraft({ ...draft, noindex: e.target.checked })
                        }
                        className="h-6 w-6 shrink-0 accent-current"
                      />
                    </label>
                    <div className="md:col-span-2">
                      <Field
                        label="توضیح متا"
                        value={draft.metaDescription}
                        max={320}
                        textarea
                        onChange={(v) =>
                          setDraft({ ...draft, metaDescription: v })
                        }
                      />
                    </div>
                    <Field
                      label="کنونیکال"
                      value={draft.canonicalUrl}
                      max={2048}
                      dir="ltr"
                      hint="آدرس کامل با https. اگر به صفحه دیگری اشاره کند، این صفحه از سایت‌مپ حذف می‌شود."
                      onChange={(v) => setDraft({ ...draft, canonicalUrl: v })}
                    />
                    <Field
                      label="تصویر اشتراک‌گذاری (OG Image)"
                      value={draft.ogImage}
                      max={2048}
                      dir="ltr"
                      hint="خالی یعنی تصویر پیش‌فرض خود صفحه."
                      onChange={(v) => setDraft({ ...draft, ogImage: v })}
                    />
                    <Field
                      label="عنوان اشتراک‌گذاری (OG Title)"
                      value={draft.ogTitle}
                      max={160}
                      hint="خالی یعنی همان متا تایتل."
                      onChange={(v) => setDraft({ ...draft, ogTitle: v })}
                    />
                    <Field
                      label="توضیح اشتراک‌گذاری (OG Description)"
                      value={draft.ogDescription}
                      max={320}
                      textarea
                      hint="خالی یعنی همان توضیح متا."
                      onChange={(v) =>
                        setDraft({ ...draft, ogDescription: v })
                      }
                    />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <Button
                      variant="primary"
                      className="h-11"
                      isDisabled={saving || !dirty}
                      onPress={() => void save(page)}
                    >
                      {saving
                        ? "در حال ذخیره..."
                        : dirty
                          ? "ذخیره تغییرات"
                          : "تغییری نیست"}
                    </Button>
                    {page.override && (
                      <Button
                        variant="secondary"
                        className="h-11"
                        isDisabled={saving}
                        onPress={() => void reset(page)}
                      >
                        <RotateCcw size={16} aria-hidden />
                        برگرداندن به پیش‌فرض
                      </Button>
                    )}
                    {dirty && (
                      <span className="text-body-sm font-semibold text-warning">
                        تغییرات ذخیره‌نشده داری
                      </span>
                    )}
                  </div>
                  {notice && (
                    <p role="status" className="mt-3 text-body-sm">
                      {notice}
                    </p>
                  )}
                </div>
              )}
            </section>
          );
        })}
        {pages && filtered.length === 0 && (
          <p className="rounded-xl border border-dashed border-border bg-surface p-8 text-center text-body-sm text-muted">
            صفحه‌ای با این جستجو و فیلتر پیدا نشد.
          </p>
        )}
      </div>
    </div>
  );
}
