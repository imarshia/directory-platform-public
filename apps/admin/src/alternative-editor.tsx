import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Chip } from "@heroui/react";
import type { ToolAlternative, ToolProfile } from "@directory/shared";
import { crud, toolsApi, type Row, type ToolProfileInput } from "./lib/api";
import { ToolAdminPanel } from "./tool-admin";
import { ArticleEditor } from "./article-editor";

/**
 * Alternatives editor (2026-12-28, Arshia's request): one professional
 * place to edit every alternative/tool: texts, long description,
 * features, classification, links, pricing, logo and product
 * screenshot (upload or pick from media library, with preview), the
 * famous-tool relation and publish status. Unknown attributes and
 * profile fields the form does not show are preserved on save.
 */


const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inlineHtml = (t: string) => esc(t).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
/** Legacy plain/markup long text -> HTML for the TipTap editor. HTML passes through. */
export function longTextToHtml(value: string): string {
  const v = value.trim();
  if (!v) return "";
  if (v.startsWith("<")) return v;
  return v.split(/\n{2,}/).map((chunk) => {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    const out: string[] = []; let list: string[] = [];
    const flush = () => { if (list.length) { out.push(`<ul>${list.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</ul>`); list = []; } };
    for (const line of lines) {
      if (line.startsWith("## ")) { flush(); out.push(`<h3>${inlineHtml(line.slice(3))}</h3>`); }
      else if (line.startsWith("- ")) list.push(line.slice(2));
      else { flush(); out.push(`<p>${inlineHtml(line)}</p>`); }
    }
    flush(); return out.join("");
  }).join("");
}

const inputClass =
  "mt-1 h-11 w-full rounded-lg border border-border bg-field px-3 text-body-sm";
const textareaClass =
  "mt-1 w-full rounded-lg border border-border bg-field px-3 py-2 text-body-sm";

export interface AlternativeForm {
  name: string;
  slug: string;
  summary: string;
  description: string;
  longDescription: string;
  features: string;
  category: string;
  categoryId: string;
  kind: string;
  isAi: boolean;
  audience: string;
  selfHostDifficulty: string;
  websiteUrl: string;
  documentationUrl: string;
  repositoryUrl: string;
  license: string;
  pricingModel: string;
  pricingLabel: string;
  trial: string;
  persianSupport: string;
  originCountry: string;
  coverMediaId: string;
  screenshotMediaId: string;
  status: string;
  famousToolId: string;
  relationReason: string;
  relationStatus: string;
  metaTitle: string;
  metaDescription: string;
  noindex: boolean;
}

export const emptyAlternativeForm: AlternativeForm = {
  name: "",
  slug: "",
  summary: "",
  description: "",
  longDescription: "",
  features: "",
  category: "",
  categoryId: "",
  kind: "oss",
  isAi: false,
  audience: "",
  selfHostDifficulty: "",
  websiteUrl: "",
  documentationUrl: "",
  repositoryUrl: "",
  license: "",
  pricingModel: "unknown",
  pricingLabel: "",
  trial: "",
  persianSupport: "",
  originCountry: "",
  coverMediaId: "",
  screenshotMediaId: "",
  status: "draft",
  famousToolId: "",
  relationReason: "",
  relationStatus: "published",
  metaTitle: "",
  metaDescription: "",
  noindex: false,
};

const str = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

export function formFromRow(
  row: Row,
  profile: ToolProfile | null,
  relation: ToolAlternative | null,
): AlternativeForm {
  const attrs =
    row.attributes && typeof row.attributes === "object"
      ? (row.attributes as Record<string, unknown>)
      : {};
  return {
    name: str(row.name),
    slug: str(row.slug),
    summary: str(row.summary),
    description: str(row.description),
    longDescription: str(attrs.longDescription),
    features: str(attrs.features)
      .split(/[,،]/)
      .map((item) => item.trim())
      .filter(Boolean)
      .join("\n"),
    category: str(attrs.category),
    categoryId: str(row.categoryId),
    kind: str(attrs.kind) || "oss",
    isAi: attrs.isAi === "true" || attrs.isAi === true,
    audience: str(attrs.audience),
    selfHostDifficulty: str(attrs.selfHostDifficulty),
    websiteUrl: str(row.websiteUrl),
    documentationUrl: profile?.documentationUrl ?? str(attrs.docsUrl),
    repositoryUrl: profile?.repositoryUrl ?? "",
    license: profile?.license ?? "",
    pricingModel: profile?.pricingModel ?? "unknown",
    pricingLabel: str(attrs.pricingLabel),
    trial: str(attrs.trial),
    persianSupport:
      profile?.persianSupport === null || profile?.persianSupport === undefined
        ? ""
        : profile.persianSupport
          ? "true"
          : "false",
    originCountry: profile?.originCountry ?? "",
    coverMediaId: str(row.coverMediaId),
    screenshotMediaId: str(attrs.screenshotMediaId),
    status: str(row.status) || "draft",
    famousToolId: relation?.toolId ?? "",
    relationReason: relation?.reason ?? "",
    relationStatus: relation?.status ?? "published",
    metaTitle: str(row.metaTitle),
    metaDescription: str(row.metaDescription),
    noindex: Boolean(row.noindex),
  };
}

const orNull = (value: string): string | null =>
  value.trim() === "" ? null : value.trim();

/** Listing body; unknown attributes survive, edited keys are set/removed. */
export function buildListingBody(
  row: Row | null,
  form: AlternativeForm,
): Record<string, unknown> {
  const attributes: Record<string, unknown> = {
    ...((row?.attributes as Record<string, unknown>) ?? {}),
  };
  const setAttr = (key: string, value: string) => {
    if (value.trim() === "") delete attributes[key];
    else attributes[key] = value.trim();
  };
  setAttr("kind", form.kind);
  if (form.isAi) attributes.isAi = "true";
  else delete attributes.isAi;
  setAttr("category", form.category);
  setAttr("audience", form.audience);
  setAttr("selfHostDifficulty", form.selfHostDifficulty);
  setAttr(
    "features",
    form.features
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean)
      .join("، "),
  );
  setAttr("longDescription", form.longDescription);
  setAttr("pricingLabel", form.pricingLabel);
  setAttr("trial", form.trial);
  setAttr("screenshotMediaId", form.screenshotMediaId);
  setAttr("docsUrl", form.documentationUrl);
  return {
    type: "tool",
    name: form.name.trim(),
    slug: form.slug.trim(),
    summary: form.summary.trim(),
    description: orNull(form.description),
    categoryId: orNull(form.categoryId),
    cityId: null,
    status: form.status,
    coverMediaId: orNull(form.coverMediaId),
    websiteUrl: orNull(form.websiteUrl),
    phone: row?.phone ?? null,
    address: row?.address ?? null,
    attributes,
    metaTitle: orNull(form.metaTitle),
    metaDescription: orNull(form.metaDescription),
    canonicalUrl: row?.canonicalUrl ?? null,
    noindex: form.noindex,
    sourceType: row?.sourceType ?? "research",
    sourceUrl: row?.sourceUrl ?? null,
    verificationStatus: row?.verificationStatus ?? "unverified",
    lastCheckedAt: row?.lastCheckedAt ?? null,
  };
}

/** Profile body; fields the form does not show keep their stored values. */
export function buildProfileBody(
  profile: ToolProfile | null,
  form: AlternativeForm,
): ToolProfileInput {
  return {
    documentationUrl: orNull(form.documentationUrl),
    pricingModel: form.pricingModel as ToolProfileInput["pricingModel"],
    pricingUrl: profile?.pricingUrl ?? null,
    pricingNotes: profile?.pricingNotes ?? null,
    pricingVerifiedAt: profile?.pricingVerifiedAt ?? null,
    isOpenSource: form.kind === "oss",
    license: orNull(form.license),
    repositoryUrl: orNull(form.repositoryUrl),
    selfHosting: profile?.selfHosting ?? form.kind === "oss",
    deploymentModel: profile?.deploymentModel ?? null,
    platforms: profile?.platforms ?? [],
    languages: profile?.languages ?? (form.kind === "ir" ? ["fa"] : []),
    apiAvailable: profile?.apiAvailable ?? null,
    originCountry: orNull(form.originCountry),
    iranAvailability: profile?.iranAvailability ?? "not_verified",
    persianSupport:
      form.persianSupport === "" ? null : form.persianSupport === "true",
    paymentAccessibility: profile?.paymentAccessibility ?? null,
    registrationLimitations: profile?.registrationLimitations ?? null,
    regionalRestrictions: profile?.regionalRestrictions ?? null,
    iranNotes: profile?.iranNotes ?? null,
    iranVerifiedAt: profile?.iranVerifiedAt ?? null,
    verificationStatus: profile?.verificationStatus ?? "draft",
    lastVerifiedAt: profile?.lastVerifiedAt ?? null,
    verificationNotes: profile?.verificationNotes ?? null,
  };
}

export function validateAlternativeForm(form: AlternativeForm): string | null {
  if (form.name.trim().length < 2) return "نام محصول را بنویس.";
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim()) ||
    form.slug.trim().length < 2
  )
    return "اسلاگ باید فقط حروف کوچک انگلیسی، عدد و خط تیره داشته باشد.";
  const summary = form.summary.trim();
  if (summary.length < 10 || summary.length > 320)
    return "متن کوتاه کارت باید بین ۱۰ تا ۳۲۰ کاراکتر باشد.";
  for (const [label, value] of [
    ["وب‌سایت", form.websiteUrl],
    ["مستندات", form.documentationUrl],
    ["مخزن کد", form.repositoryUrl],
  ] as const) {
    if (value.trim() !== "" && !value.trim().startsWith("https://"))
      return `آدرس ${label} باید با https:// شروع شود.`;
  }
  if (form.longDescription.trim().length > 30000)
    return "توضیحات بیشتر خیلی طولانی است.";
  if (form.famousToolId && form.relationReason.trim() === "")
    return "دلیل جایگزینی را بنویس؛ روی کارت نمایش داده می‌شود.";
  return null;
}

async function loadAllTools(): Promise<Row[]> {
  const tools: Row[] = [];
  let cursor: string | null = null;
  do {
    const data = await crud.list(
      `listings?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    tools.push(...data.items.filter((row) => row.type === "tool"));
    cursor = data.nextCursor ?? null;
  } while (cursor);
  return tools.sort((a, b) => str(a.name).localeCompare(str(b.name), "fa"));
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <h3 className="text-h3 font-semibold">{title}</h3>
      {hint && <p className="mt-1 text-body-sm text-muted">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <span className="text-body-sm font-semibold">{label}</span>
      {children}
      {hint && <p className="mt-1 text-caption text-muted">{hint}</p>}
    </div>
  );
}

function ImageField({
  label,
  hint,
  media,
  value,
  onChange,
  onUploaded,
  square,
}: {
  label: string;
  hint: string;
  media: Row[];
  value: string;
  onChange: (id: string) => void;
  onUploaded: (row: Row) => void;
  square?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  async function upload(file: File) {
    setUploading(true);
    setError(null);
    try {
      const { item } = await crud.uploadMedia(file, label);
      onUploaded(item);
      onChange(item.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "آپلود ناموفق بود.");
    } finally {
      setUploading(false);
    }
  }
  return (
    <Field label={label} hint={hint}>
      <div className="mt-2 flex items-start gap-4">
        {value ? (
          <img
            src={`/api/admin/media/${value}/file`}
            alt={label}
            className={
              square
                ? "h-20 w-20 rounded-xl border border-border object-contain bg-field p-1"
                : "h-28 w-48 rounded-xl border border-border object-cover"
            }
          />
        ) : (
          <div
            className={`flex items-center justify-center rounded-xl border border-dashed border-border text-caption text-muted ${
              square ? "h-20 w-20" : "h-28 w-48"
            }`}
          >
            عکسی نیست
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            isDisabled={uploading}
            onPress={() => fileRef.current?.click()}
          >
            {uploading ? "در حال آپلود..." : "آپلود عکس تازه"}
          </Button>
          <Button size="sm" onPress={() => setPicking((open) => !open)}>
            انتخاب از کتابخانه رسانه
          </Button>
          {value && (
            <Button
              size="sm"
              variant="danger-soft"
              onPress={() => onChange("")}
            >
              حذف عکس
            </Button>
          )}
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="mt-2 text-caption font-semibold text-danger">
          {error}
        </p>
      )}
      {picking && (
        <div className="mt-3 grid max-h-64 grid-cols-4 gap-2 overflow-y-auto rounded-lg border border-border p-2 sm:grid-cols-6">
          {media.map((row) => (
            <button
              key={row.id}
              type="button"
              title={str(row.altText ?? row.filename)}
              aria-pressed={value === row.id}
              onClick={() => {
                onChange(row.id);
                setPicking(false);
              }}
              className={`overflow-hidden rounded-lg border-2 ${
                value === row.id ? "border-accent" : "border-transparent"
              }`}
            >
              <img
                src={`/api/admin/media/${row.id}/file`}
                alt={str(row.altText)}
                loading="lazy"
                className="h-16 w-full object-cover"
              />
            </button>
          ))}
          {media.length === 0 && (
            <p className="col-span-full px-2 py-4 text-body-sm text-muted">
              کتابخانه رسانه خالی است؛ اول یک عکس آپلود کن.
            </p>
          )}
        </div>
      )}
    </Field>
  );
}

const statusOptions = [
  { value: "draft", label: "پیش‌نویس" },
  { value: "published", label: "منتشرشده" },
  { value: "archived", label: "بایگانی" },
];

export function AlternativesEditor() {
  const [tools, setTools] = useState<Row[]>([]);
  const [media, setMedia] = useState<Row[]>([]);
  const [categories, setCategories] = useState<Row[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [profile, setProfile] = useState<ToolProfile | null>(null);
  const [relation, setRelation] = useState<ToolAlternative | null>(null);
  const [form, setForm] = useState<AlternativeForm | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [toolRows, mediaData, categoryData] = await Promise.all([
        loadAllTools(),
        crud.list("media"),
        crud.list("categories"),
      ]);
      setTools(toolRows);
      setMedia(mediaData.items);
      setCategories(categoryData.items);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "دریافت فهرست ناموفق بود.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter(
      (row) =>
        str(row.name).toLowerCase().includes(q) ||
        str(row.slug).toLowerCase().includes(q),
    );
  }, [tools, query]);

  const set = (patch: Partial<AlternativeForm>) => {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setDirty(true);
    setMessage(null);
  };

  async function openTool(row: Row) {
    if (
      dirty &&
      !confirm("تغییرات ذخیره‌نشده داری. بدون ذخیره بری سراغ ابزار بعدی؟")
    )
      return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const [profileData, relations] = await Promise.all([
        toolsApi.getProfile(row.id),
        toolsApi.listAlternatives(row.id),
      ]);
      const rel = relations.alternativeFor[0] ?? null;
      setSelected(row);
      setProfile(profileData.profile);
      setRelation(rel);
      setForm(formFromRow(row, profileData.profile, rel));
      setDirty(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "باز کردن ابزار ناموفق بود.",
      );
    } finally {
      setBusy(false);
    }
  }

  function startCreate() {
    if (
      dirty &&
      !confirm("تغییرات ذخیره‌نشده داری. بدون ذخیره ابزار تازه بسازی؟")
    )
      return;
    setSelected(null);
    setProfile(null);
    setRelation(null);
    setForm({ ...emptyAlternativeForm });
    setDirty(false);
    setMessage(null);
    setError(null);
  }

  async function save() {
    if (!form) return;
    const invalid = validateAlternativeForm(form);
    if (invalid) {
      setError(invalid);
      return;
    }
    if (
      selected &&
      form.slug.trim() !== str(selected.slug) &&
      !confirm(
        "اسلاگ را عوض کردی؛ آدرس صفحه ابزار عوض می‌شود و لینک‌های قبلی می‌شکنند. مطمئنی؟",
      )
    )
      return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const body = buildListingBody(selected, form);
      let toolId = selected?.id;
      if (selected) {
        await crud.update("listings", selected.id, body);
      } else {
        const created = (await crud.create("listings", body)) as {
          item?: Row;
          id?: string;
        };
        toolId = created.item?.id ?? created.id;
        if (!toolId) throw new Error("ابزار ساخته شد ولی شناسه‌اش برنگشت.");
      }
      if (!toolId) throw new Error("شناسه ابزار مشخص نیست.");
      const savedToolId: string = toolId;
      await toolsApi.saveProfile(savedToolId, buildProfileBody(profile, form));
      // Famous-tool relation: this tool replaces the selected famous tool.
      if (relation && relation.toolId !== form.famousToolId) {
        await toolsApi.removeAlternative(relation.toolId, savedToolId);
      }
      if (form.famousToolId) {
        const relationBody = {
          alternativeToolId: savedToolId,
          reason: form.relationReason.trim(),
          useCase: relation?.useCase ?? form.relationReason.trim(),
          differences: relation?.differences ?? null,
          sortOrder: relation?.sortOrder ?? 0,
          status: form.relationStatus as "draft" | "published" | "archived",
        };
        try {
          await toolsApi.addAlternative(form.famousToolId, relationBody);
        } catch {
          await toolsApi.updateAlternative(form.famousToolId, relationBody);
        }
      }
      setDirty(false);
      setMessage(
        "ذخیره شد. برای دیده شدن روی سایت عمومی، از بخش انتشار پابلیش بزن.",
      );
      const fresh = await loadAllTools();
      setTools(fresh);
      const row = fresh.find((item) => item.id === savedToolId);
      if (row) {
        setSelected(row);
        const relations = await toolsApi.listAlternatives(savedToolId);
        setRelation(relations.alternativeFor[0] ?? null);
        const profileData = await toolsApi.getProfile(savedToolId);
        setProfile(profileData.profile);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `ذخیره کامل نشد: ${err.message}`
          : "ذخیره ناموفق بود.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected) return;
    if (
      !confirm(
        `«${str(selected.name)}» حذف شود؟ رابطه جایگزینی و صفحه‌اش هم از بین می‌رود.`,
      )
    )
      return;
    setBusy(true);
    try {
      await crud.remove("listings", selected.id);
      setSelected(null);
      setForm(null);
      setDirty(false);
      setMessage("حذف شد. برای اعمال روی سایت عمومی پابلیش بزن.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "حذف ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-h1 font-bold">ویرایش جایگزین‌ها و ابزارها</h2>
          <p className="mt-1 text-body-sm text-muted">
            هر ابزار را انتخاب کن و متن‌ها، عکس‌ها و رابطه جایگزینی‌اش را
            همین‌جا اصلاح کن. {tools.length.toLocaleString("fa-IR")} ابزار ثبت
            شده است.
          </p>
        </div>
        <Button variant="primary" className="h-11 px-5" onPress={startCreate}>
          + ابزار تازه
        </Button>
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="rounded-xl border border-border bg-surface p-4 xl:sticky xl:top-20">
          <input
            aria-label="جستجوی ابزار"
            placeholder="جستجو با نام یا اسلاگ..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={inputClass}
          />
          <div className="mt-3 max-h-[70vh] space-y-1 overflow-y-auto">
            {loading && (
              <p className="px-2 py-6 text-center text-body-sm text-muted">
                در حال دریافت...
              </p>
            )}
            {loadError && (
              <div className="px-2 py-6 text-center">
                <p
                  role="alert"
                  className="text-body-sm font-semibold text-danger"
                >
                  {loadError}
                </p>
                <Button size="sm" className="mt-3" onPress={() => void load()}>
                  تلاش دوباره
                </Button>
              </div>
            )}
            {!loading &&
              filtered.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => void openTool(row)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-right ${
                    selected?.id === row.id
                      ? "bg-accent-soft"
                      : "hover:bg-surface-2"
                  }`}
                >
                  {row.coverMediaId ? (
                    <img
                      src={`/api/admin/media/${str(row.coverMediaId)}/file`}
                      alt=""
                      loading="lazy"
                      className="h-9 w-9 shrink-0 rounded-lg border border-border object-contain bg-field p-0.5"
                    />
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-border text-caption text-muted">
                      بدون لوگو
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm font-semibold">
                      {str(row.name)}
                    </span>
                    <span
                      dir="ltr"
                      className="block truncate text-caption text-muted"
                    >
                      {str(row.slug)}
                    </span>
                  </span>
                  <Chip size="sm" variant="soft">
                    {statusOptions.find((o) => o.value === row.status)?.label ??
                      str(row.status)}
                  </Chip>
                </button>
              ))}
            {!loading && !loadError && filtered.length === 0 && (
              <p className="px-2 py-6 text-center text-body-sm text-muted">
                ابزاری با این جستجو پیدا نشد.
              </p>
            )}
          </div>
        </div>

        <div className="min-w-0">
          {!form ? (
            <div className="rounded-xl border border-dashed border-border bg-surface p-10 text-center">
              <p className="text-h3 font-semibold">
                یک ابزار را از فهرست انتخاب کن
              </p>
              <p className="mx-auto mt-2 max-w-md text-body-sm text-muted">
                توضیحات، توضیحات بیشتر، ویژگی‌ها، لوگو، اسکرین‌شات محصول و رابطه
                جایگزینی هر ابزار همین‌جا ویرایش می‌شود.
              </p>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
              className="space-y-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-h2 font-bold">
                  {selected ? `ویرایش ${str(selected.name)}` : "ابزار تازه"}
                  {dirty && (
                    <span className="ms-2 text-caption font-semibold text-danger">
                      تغییرات ذخیره‌نشده
                    </span>
                  )}
                </h3>
                <div className="flex gap-2">
                  {selected && (
                    <Button
                      variant="danger-soft"
                      className="h-11"
                      isDisabled={busy}
                      onPress={() => void remove()}
                    >
                      حذف ابزار
                    </Button>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    className="h-11 px-6"
                    isDisabled={busy}
                  >
                    {busy ? "در حال ذخیره..." : "ذخیره تغییرات"}
                  </Button>
                </div>
              </div>
              {error && (
                <p
                  role="alert"
                  className="text-body-sm font-semibold text-danger"
                >
                  {error}
                </p>
              )}
              {message && (
                <p role="status" className="text-body-sm font-semibold">
                  {message}
                </p>
              )}

              <Section title="مشخصات اصلی">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="نام محصول">
                    <input
                      value={form.name}
                      onChange={(e) => set({ name: e.target.value })}
                      className={inputClass}
                      required
                    />
                  </Field>
                  <Field
                    label="اسلاگ (آدرس صفحه)"
                    hint="عوض کردنش آدرس صفحه را عوض می‌کند و لینک‌های قبلی می‌شکنند."
                  >
                    <input
                      dir="ltr"
                      value={form.slug}
                      onChange={(e) => set({ slug: e.target.value })}
                      className={inputClass}
                      required
                    />
                  </Field>
                  <Field label="وضعیت انتشار">
                    <select
                      value={form.status}
                      onChange={(e) => set({ status: e.target.value })}
                      className={inputClass}
                    >
                      {statusOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="دسته‌بندی سایت">
                    <select
                      value={form.categoryId}
                      onChange={(e) => set({ categoryId: e.target.value })}
                      className={inputClass}
                    >
                      <option value="">بدون دسته‌بندی</option>
                      {categories.map((row) => (
                        <option key={row.id} value={row.id}>
                          {str(row.name ?? row.slug)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </Section>

              <Section
                title="توضیحات"
                hint="متن کوتاه روی کارت، توضیح کامل هنگام هاور و توضیحات بیشتر در صفحه جزئیات ابزار نمایش داده می‌شود."
              >
                <Field
                  label={`متن کوتاه کارت (${form.summary.trim().length.toLocaleString("fa-IR")} از ۳۲۰ کاراکتر)`}
                >
                  <textarea
                    rows={2}
                    value={form.summary}
                    onChange={(e) => set({ summary: e.target.value })}
                    className={textareaClass}
                    required
                  />
                </Field>
                <Field label="توضیح کامل (متن روی کارت هنگام هاور)">
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => set({ description: e.target.value })}
                    className={textareaClass}
                  />
                </Field>
                <Field
                  label="توضیحات بیشتر (صفحه جزئیات)"
                  hint="همان ویرایشگر صفحه مقاله: تیتر، بولد، لیست، لینک و عکس وسط متن. تولبار هنگام اسکرول می‌چسبد."
                >
                  <ArticleEditor
                    key={selected?.id ?? "new"}
                    value={longTextToHtml(form.longDescription)}
                    onChange={(html) => set({ longDescription: html })}
                    media={media}
                  />
                </Field>
                <Field label="قابلیت‌های کلیدی" hint="هر قابلیت در یک خط جدا.">
                  <textarea
                    rows={5}
                    value={form.features}
                    onChange={(e) => set({ features: e.target.value })}
                    className={textareaClass}
                  />
                </Field>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="مخاطب و کاربرد">
                    <input
                      value={form.audience}
                      onChange={(e) => set({ audience: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="سختی نصب روی سرور شخصی">
                    <input
                      value={form.selfHostDifficulty}
                      onChange={(e) =>
                        set({ selfHostDifficulty: e.target.value })
                      }
                      className={inputClass}
                    />
                  </Field>
                </div>
              </Section>

              <Section title="عکس‌ها">
                <ImageField
                  label="لوگوی واقعی محصول"
                  hint="روی کارت لیستینگ و بالای صفحه جزئیات نمایش داده می‌شود."
                  media={media}
                  value={form.coverMediaId}
                  onChange={(id) => set({ coverMediaId: id })}
                  onUploaded={(row) => setMedia((items) => [row, ...items])}
                  square
                />
                <ImageField
                  label="اسکرین‌شات محیط محصول"
                  hint="در صفحه جزئیات ابزار نمایش داده می‌شود؛ اگر خالی باشد آن بخش اصلا نمی‌آید."
                  media={media}
                  value={form.screenshotMediaId}
                  onChange={(id) => set({ screenshotMediaId: id })}
                  onUploaded={(row) => setMedia((items) => [row, ...items])}
                />
              </Section>

              <Section title="دسته‌بندی و نوع">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="نوع ابزار">
                    <select
                      value={form.kind}
                      onChange={(e) => set({ kind: e.target.value })}
                      className={inputClass}
                    >
                      <option value="oss">متن‌باز</option>
                      <option value="ir">ایرانی</option>
                    </select>
                  </Field>
                  <Field label="دسته موضوعی (متن روی کارت)">
                    <input
                      value={form.category}
                      onChange={(e) => set({ category: e.target.value })}
                      placeholder="مثلا رابط چت هوش مصنوعی"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="پشتیبانی فارسی و راست‌چین">
                    <select
                      value={form.persianSupport}
                      onChange={(e) => set({ persianSupport: e.target.value })}
                      className={inputClass}
                    >
                      <option value="">نامشخص</option>
                      <option value="true">بله</option>
                      <option value="false">نه</option>
                    </select>
                  </Field>
                  <Field label="کشور مبدا">
                    <input
                      value={form.originCountry}
                      onChange={(e) => set({ originCountry: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-body-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={form.isAi}
                    onChange={(e) => set({ isAi: e.target.checked })}
                    className="h-5 w-5"
                  />
                  ابزار هوش مصنوعی است (بج AI کنار عنوان صفحه جزئیات)
                </label>
              </Section>

              <Section title="لینک‌ها و قیمت">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="وب‌سایت محصول">
                    <input
                      dir="ltr"
                      value={form.websiteUrl}
                      onChange={(e) => set({ websiteUrl: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="مستندات">
                    <input
                      dir="ltr"
                      value={form.documentationUrl}
                      onChange={(e) =>
                        set({ documentationUrl: e.target.value })
                      }
                      className={inputClass}
                    />
                  </Field>
                  <Field label="مخزن کد (گیت‌هاب)">
                    <input
                      dir="ltr"
                      value={form.repositoryUrl}
                      onChange={(e) => set({ repositoryUrl: e.target.value })}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="لایسنس">
                    <input
                      dir="ltr"
                      value={form.license}
                      onChange={(e) => set({ license: e.target.value })}
                      placeholder="MIT"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="مدل قیمت‌گذاری">
                    <select
                      value={form.pricingModel}
                      onChange={(e) => set({ pricingModel: e.target.value })}
                      className={inputClass}
                    >
                      <option value="unknown">نامشخص</option>
                      <option value="free">رایگان</option>
                      <option value="freemium">رایگان با نسخه پولی</option>
                      <option value="paid">پولی</option>
                      <option value="free_trial">اشتراک با نسخه آزمایشی</option>
                      <option value="usage_based">بر اساس مصرف</option>
                    </select>
                  </Field>
                  <Field label="برچسب قیمت روی کارت">
                    <input
                      value={form.pricingLabel}
                      onChange={(e) => set({ pricingLabel: e.target.value })}
                      placeholder="مثلا از ماهی ۴۹۰ هزار تومان"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="نسخه آزمایشی">
                    <input
                      value={form.trial}
                      onChange={(e) => set({ trial: e.target.value })}
                      placeholder="مثلا ۱۴ روز رایگان"
                      className={inputClass}
                    />
                  </Field>
                </div>
              </Section>

              <Section
                title="جایگزین کدام ابزار معروف است؟"
                hint="کارت فقط وقتی روی صفحه جایگزین‌ها می‌آید که این رابطه منتشر شده باشد."
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="ابزار معروف">
                    <select
                      value={form.famousToolId}
                      onChange={(e) => set({ famousToolId: e.target.value })}
                      className={inputClass}
                    >
                      <option value="">بدون رابطه</option>
                      {tools
                        .filter((row) => row.id !== selected?.id)
                        .map((row) => (
                          <option key={row.id} value={row.id}>
                            {str(row.name)}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Field label="وضعیت رابطه">
                    <select
                      value={form.relationStatus}
                      onChange={(e) => set({ relationStatus: e.target.value })}
                      className={inputClass}
                    >
                      {statusOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="دلیل جایگزینی (روی کارت نمایش داده می‌شود)">
                  <textarea
                    rows={2}
                    value={form.relationReason}
                    onChange={(e) => set({ relationReason: e.target.value })}
                    className={textareaClass}
                  />
                </Field>
              </Section>

              <Section
                title="سئو"
                hint="اگر خالی بماند، تایتل و توضیح متا خودکار از نام ابزار و رابطه جایگزینی ساخته می‌شود."
              >
                <Field
                  label={`متا تایتل (${[...form.metaTitle].length.toLocaleString("fa-IR")} از ۶۰ کاراکتر)`}
                >
                  <input
                    value={form.metaTitle}
                    onChange={(e) => set({ metaTitle: e.target.value })}
                    className={inputClass}
                  />
                </Field>
                <Field
                  label={`متا دیسکریپشن (${[...form.metaDescription].length.toLocaleString("fa-IR")} از ۱۶۰ کاراکتر)`}
                >
                  <textarea
                    rows={2}
                    value={form.metaDescription}
                    onChange={(e) => set({ metaDescription: e.target.value })}
                    className={textareaClass}
                  />
                </Field>
                <label className="flex cursor-pointer items-center gap-2 text-body-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={form.noindex}
                    onChange={(e) => set({ noindex: e.target.checked })}
                    className="h-5 w-5"
                  />
                  نوایندکس شود
                </label>
              </Section>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  variant="primary"
                  className="h-11 px-6"
                  isDisabled={busy}
                >
                  {busy ? "در حال ذخیره..." : "ذخیره تغییرات"}
                </Button>
                {message && (
                  <p role="status" className="text-body-sm font-semibold">
                    {message}
                  </p>
                )}
                {error && (
                  <p
                    role="alert"
                    className="text-body-sm font-semibold text-danger"
                  >
                    {error}
                  </p>
                )}
              </div>
            </form>
          )}

          {selected && form && (
            <details className="mt-6 rounded-xl border border-border bg-surface p-5">
              <summary className="cursor-pointer text-body-sm font-semibold">
                منابع بررسی و تنظیمات پیشرفته پروفایل
              </summary>
              <ToolAdminPanel
                key={selected.id}
                toolId={selected.id}
                toolName={str(selected.name)}
              />
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
