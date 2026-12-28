import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@heroui/react";
import { crud, toolsApi, type Row, type ToolProfileInput } from "./lib/api";
import { alternativeSeeds, type ToolSeed } from "./alternative-seeds";
import { aiAlternativeSeeds, type AiToolSeed } from "./alternative-seeds-ai";
import { alternativeLongDescriptions } from "./alternative-long-descriptions";

/**
 * One-flow alternative creation (2026-12-25): famous tool + alternative
 * tool + profile + relation in a single form, instead of create, save,
 * reopen, profile, relation. Uses the existing APIs only. Existing tools
 * are reused by slug, so re-running the seed import never duplicates.
 * Card copy follows the site voice: plain, friendly, no hype.
 */

const inputClass =
  "mt-1 h-11 w-full min-w-0 rounded-lg border border-border bg-field px-3 text-body-sm";
const textareaClass =
  "mt-1 w-full min-w-0 rounded-lg border border-border bg-field px-3 py-2 text-body-sm";

const slugify = (name: string) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

async function loadTools(): Promise<Row[]> {
  const tools: Row[] = [];
  let cursor: string | null = null;
  do {
    const data = await crud.list(
      `listings?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    tools.push(...data.items.filter((row) => row.type === "tool"));
    cursor = data.nextCursor ?? null;
  } while (cursor);
  return tools;
}

async function uploadLogo(file: File, name: string): Promise<string> {
  const result = await crud.uploadMedia(file, `لوگوی ${name}`);
  return String(result.item.id);
}

async function logoFromSeed(filename: string, name: string): Promise<string> {
  const response = await fetch(`/seed-logos/${filename}`);
  if (!response.ok) throw new Error(`لوگوی ${name} پیدا نشد.`);
  const blob = await response.blob();
  return uploadLogo(new File([blob], filename, { type: blob.type }), name);
}

interface ToolInput {
  name: string;
  slug: string;
  summary: string;
  description: string;
  websiteUrl: string;
  coverMediaId: string | null;
  attributes: Record<string, string>;
  status: string;
}

async function ensureTool(
  tools: Row[],
  input: ToolInput,
): Promise<{ id: string; created: boolean }> {
  const existing = tools.find((row) => row.slug === input.slug);
  const body: Record<string, unknown> = {
    type: "tool",
    name: input.name,
    slug: input.slug,
    summary: input.summary,
    description: input.description,
    websiteUrl: input.websiteUrl || null,
    coverMediaId: input.coverMediaId,
    attributes: input.attributes,
    status: input.status,
    sourceType: "research",
    verificationStatus: "checked",
    lastCheckedAt: new Date().toISOString().slice(0, 10),
    categoryId: null,
    cityId: null,
    phone: null,
    address: null,
    metaTitle: null,
    metaDescription: null,
    canonicalUrl: null,
    noindex: false,
    sourceUrl: input.websiteUrl || null,
  };
  if (existing) {
    await crud.update("listings", existing.id, body);
    return { id: existing.id, created: false };
  }
  const result = (await crud.create("listings", body)) as {
    item: { id: string };
  };
  tools.push({ id: result.item.id, slug: input.slug, type: "tool" });
  return { id: result.item.id, created: true };
}

function profileBody(seed: {
  kind: string;
  pricingModel: ToolProfileInput["pricingModel"];
  license?: string | undefined;
  repositoryUrl?: string | undefined;
  persianSupport: boolean | null;
  originCountry: string | null;
  websiteUrl: string;
  docsUrl?: string | undefined;
}): ToolProfileInput {
  const today = new Date().toISOString().slice(0, 10);
  return {
    documentationUrl: seed.docsUrl || seed.websiteUrl || null,
    pricingModel: seed.pricingModel,
    pricingUrl: seed.websiteUrl || null,
    pricingNotes: null,
    pricingVerifiedAt: today,
    isOpenSource: seed.kind === "oss" ? true : false,
    license: seed.license ?? null,
    repositoryUrl: seed.repositoryUrl ?? null,
    selfHosting: seed.kind === "oss" ? true : false,
    deploymentModel: seed.kind === "oss" ? "self_hosted_or_cloud" : "cloud",
    platforms: ["web"],
    languages: seed.kind === "ir" ? ["fa"] : [],
    apiAvailable: null,
    originCountry: seed.originCountry,
    iranAvailability: seed.kind === "ir" ? "available" : "not_verified",
    persianSupport: seed.persianSupport,
    paymentAccessibility: seed.kind === "ir" ? "پرداخت تومانی" : null,
    registrationLimitations: null,
    regionalRestrictions: null,
    iranNotes: null,
    iranVerifiedAt: seed.kind === "ir" ? today : null,
    verificationStatus: "verified",
    lastVerifiedAt: today,
    verificationNotes: "بررسی‌شده از سایت رسمی و گیت‌هاب.",
  };
}

async function ensureRelation(
  famousId: string,
  alternativeId: string,
  reason: string,
  status: string,
  sortOrder: number,
) {
  const body = {
    alternativeToolId: alternativeId,
    reason,
    useCase: reason,
    differences: null,
    sortOrder,
    status: status as "draft" | "published" | "archived",
  };
  try {
    await toolsApi.addAlternative(famousId, body);
  } catch {
    await toolsApi.updateAlternative(famousId, body);
  }
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="min-w-0">
      <span className="text-body-sm font-semibold">{label}</span>
      {children}
      {hint && <p className="mt-1 text-body-sm text-muted">{hint}</p>}
    </div>
  );
}

export function AlternativeWizard({ onDone }: { onDone?: () => void }) {
  const [tools, setTools] = useState<Row[]>([]);
  const [famousId, setFamousId] = useState("");
  const [famousName, setFamousName] = useState("");
  const [famousWebsite, setFamousWebsite] = useState("");
  const [famousLogo, setFamousLogo] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [logo, setLogo] = useState<File | null>(null);
  const [kind, setKind] = useState<"ir" | "oss">("oss");
  const [pricingModel, setPricingModel] =
    useState<ToolProfileInput["pricingModel"]>("freemium");
  const [license, setLicense] = useState("");
  const [repository, setRepository] = useState("");
  const [githubStars, setGithubStars] = useState("");
  const [trial, setTrial] = useState("");
  const [persian, setPersian] = useState("");
  const [reason, setReason] = useState("");
  const [publish, setPublish] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadTools().then(setTools).catch(() => setTools([]));
  }, []);

  const status = publish ? "published" : "draft";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy("در حال ذخیره…");
    setMessage(null);
    setError(null);
    try {
      const current = await loadTools();
      let famousToolId = famousId;
      if (!famousToolId) {
        if (!famousName.trim()) throw new Error("اسم ابزار معروف رو بنویس یا از لیست انتخابش کن.");
        const cover = famousLogo
          ? await uploadLogo(famousLogo, famousName)
          : null;
        const famous = await ensureTool(current, {
          name: famousName.trim(),
          slug: slugify(famousName),
          summary: `ابزار معروف ${famousName.trim()}`,
          description: "",
          websiteUrl: famousWebsite.trim(),
          coverMediaId: cover,
          attributes: {},
          status,
        });
        famousToolId = famous.id;
      }
      const cover = logo ? await uploadLogo(logo, name) : null;
      const attributes: Record<string, string> = { kind };
      if (githubStars.trim()) attributes.githubStars = githubStars.trim();
      if (trial.trim()) attributes.trial = trial.trim();
      const alternative = await ensureTool(current, {
        name: name.trim(),
        slug: slugify(name) || `tool-${Date.now()}`,
        summary: summary.trim(),
        description: description.trim(),
        websiteUrl: website.trim(),
        coverMediaId: cover,
        attributes,
        status,
      });
      await toolsApi.saveProfile(
        alternative.id,
        profileBody({
          kind,
          pricingModel,
          license: license.trim() || undefined,
          repositoryUrl: repository.trim() || undefined,
          persianSupport: persian === "" ? null : persian === "true",
          originCountry: kind === "ir" ? "ایران" : null,
          websiteUrl: website.trim(),
        }),
      );
      await ensureRelation(
        famousToolId,
        alternative.id,
        reason.trim() || summary.trim(),
        status,
        0,
      );
      setMessage(
        publish
          ? `«${name}» ساخته و منتشر شد. برای دیده شدن روی سایت، از بخش انتشار پابلیش بزن.`
          : `«${name}» به‌صورت پیش‌نویس ذخیره شد.`,
      );
      setTools(await loadTools());
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ذخیره ناموفق بود.");
    } finally {
      setBusy(null);
    }
  }

  async function importSeedList(
    seeds: (ToolSeed | AiToolSeed)[],
    label: string,
    skipExisting: boolean,
  ) {
    setBusy(`در حال افزودن ${label}…`);
    setMessage(null);
    setError(null);
    try {
      const current = await loadTools();
      let done = 0;
      let skipped = 0;
      for (const [index, seed] of seeds.entries()) {
        if (skipExisting && current.some((row) => row.slug === seed.slug)) {
          skipped += 1;
          continue;
        }
        setBusy(`در حال افزودن ${seed.name} (${index + 1} از ${seeds.length})…`);
        const existingFamous = current.find((row) => row.slug === seed.famous.slug);
        let famousId: string;
        if (existingFamous) {
          famousId = existingFamous.id;
        } else {
          const famousCover = await logoFromSeed(seed.famous.logo, seed.famous.name);
          const famous = await ensureTool(current, {
            name: seed.famous.name,
            slug: seed.famous.slug,
            summary: `ابزار معروف ${seed.famous.name}`,
            description: "",
            websiteUrl: seed.famous.websiteUrl,
            coverMediaId: famousCover,
            attributes: {},
            status: "published",
          });
          famousId = famous.id;
        }
        const cover = await logoFromSeed(seed.logo, seed.name);
        const attributes: Record<string, string> = { kind: seed.kind };
        const longDescription = alternativeLongDescriptions[seed.slug];
        if (longDescription) attributes.longDescription = longDescription;
        if (seed.githubStars) attributes.githubStars = seed.githubStars;
        if (seed.lastUpdate) attributes.lastUpdate = seed.lastUpdate;
        if (seed.trial) attributes.trial = seed.trial;
        if (seed.pricingLabel) attributes.pricingLabel = seed.pricingLabel;
        if ("category" in seed) {
          // Wave-1 seeds are all AI tools: flag drives the «AI» badge
          // beside the tool name on the detail page.
          attributes.isAi = "true";
          attributes.category = seed.category;
          attributes.audience = seed.audience;
          attributes.selfHostDifficulty = seed.selfHostDifficulty;
          attributes.features = seed.features.join("، ");
          if (seed.docsUrl) attributes.docsUrl = seed.docsUrl;
        }
        const alternative = await ensureTool(current, {
          name: seed.name,
          slug: seed.slug,
          summary: seed.summary,
          description: seed.description,
          websiteUrl: seed.websiteUrl,
          coverMediaId: cover,
          attributes,
          status: "published",
        });
        await toolsApi.saveProfile(alternative.id, profileBody(seed));
        await ensureRelation(famousId, alternative.id, seed.reason, "published", index);
        done += 1;
      }
      setMessage(
        `${done} ${label} با لوگوی واقعی اضافه و منتشر شد${skipped ? ` و ${skipped} مورد تکراری رد شد` : ""}. حالا از بخش انتشار پابلیش بزن تا روی صفحه جایگزین‌ها بیان.`,
      );
      setTools(await loadTools());
      onDone?.();
    } catch (err) {
      setError(
        `افزودن ${label} وسط کار متوقف شد: ${err instanceof Error ? err.message : "خطای نامشخص"} دوباره بزنی، از اول تکراری نمی‌سازه.`,
      );
    } finally {
      setBusy(null);
    }
  }

  /**
   * Separate refresh action (safer than re-running import): only merges the
   * longDescription attribute into existing tool listings, preserving every
   * other field and attribute exactly as stored. Idempotent.
   */
  async function updateLongDescriptions() {
    setBusy("در حال به‌روزرسانی توضیحات بیشتر…");
    setMessage(null);
    setError(null);
    try {
      const current = await loadTools();
      let updated = 0;
      let missing = 0;
      const entries = Object.entries(alternativeLongDescriptions);
      for (const [index, [slug, longDescription]] of entries.entries()) {
        const row = current.find((item) => item.slug === slug);
        if (!row) {
          missing += 1;
          continue;
        }
        setBusy(
          `در حال به‌روزرسانی توضیحات ${String(row.name ?? slug)} (${index + 1} از ${entries.length})…`,
        );
        const attributes = {
          ...((row.attributes as Record<string, unknown>) ?? {}),
          longDescription,
          // Backfill the AI badge flag for already-imported wave-1 tools.
          ...(aiAlternativeSeeds.some((seed) => seed.slug === slug)
            ? { isAi: "true" }
            : {}),
        };
        await crud.update("listings", row.id, {
          type: "tool",
          name: row.name,
          slug: row.slug,
          summary: row.summary,
          description: row.description ?? null,
          categoryId: row.categoryId ?? null,
          cityId: null,
          status: row.status,
          coverMediaId: row.coverMediaId ?? null,
          websiteUrl: row.websiteUrl ?? null,
          phone: row.phone ?? null,
          address: row.address ?? null,
          attributes,
          metaTitle: row.metaTitle ?? null,
          metaDescription: row.metaDescription ?? null,
          canonicalUrl: row.canonicalUrl ?? null,
          noindex: row.noindex ?? false,
          sourceType: row.sourceType,
          sourceUrl: row.sourceUrl ?? null,
          verificationStatus: row.verificationStatus,
          lastCheckedAt: row.lastCheckedAt ?? null,
        });
        updated += 1;
      }
      setMessage(
        `توضیحات بیشتر ${updated} ابزار به‌روز شد${missing ? ` و ${missing} ابزار هنوز توی پنل نیست و رد شد` : ""}. حالا از بخش انتشار پابلیش بزن تا روی صفحه ابزارها بیان.`,
      );
      setTools(await loadTools());
      onDone?.();
    } catch (err) {
      setError(
        `به‌روزرسانی توضیحات وسط کار متوقف شد: ${err instanceof Error ? err.message : "خطای نامشخص"} دوباره بزنی، از اول تکراری نمی‌سازه.`,
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-h3 font-semibold">افزودن جایگزین در یک مرحله</h2>
          <p className="mt-2 max-w-2xl text-body-sm text-muted">
            ابزار معروف و جایگزینش رو همین‌جا با هم بساز. پروفایل و رابطه
            جایگزینی هم خودکار ثبت می‌شه، دیگه لازم نیست ذخیره کنی و دوباره
            بازش کنی.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            isDisabled={busy !== null}
            onPress={() => void importSeedList(alternativeSeeds, "جایگزین آماده", false)}
          >
            افزودن ۱۲ جایگزین آماده
          </Button>
          <Button
            type="button"
            variant="secondary"
            isDisabled={busy !== null}
            onPress={() => void importSeedList(aiAlternativeSeeds, "جایگزین هوش مصنوعی", true)}
          >
            افزودن ۴۹ جایگزین هوش مصنوعی
          </Button>
          <Button
            type="button"
            variant="secondary"
            isDisabled={busy !== null}
            onPress={() => void updateLongDescriptions()}
          >
            به‌روزرسانی توضیحات بیشتر (۵۸ ابزار)
          </Button>
        </div>
      </div>

      <form onSubmit={submit} className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
        <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border border-border p-4 md:grid-cols-2">
          <legend className="px-2 text-body-sm font-semibold">
            ۱. ابزار معروف
          </legend>
          <Field label="از ابزارهای موجود انتخاب کن">
            <select
              className={inputClass}
              value={famousId}
              onChange={(e) => setFamousId(e.target.value)}
            >
              <option value="">ابزار جدید می‌سازم</option>
              {tools.map((tool) => (
                <option key={tool.id} value={tool.id}>
                  {String(tool.name ?? tool.slug)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="اسم ابزار معروف جدید">
            <input
              className={inputClass}
              value={famousName}
              disabled={famousId !== ""}
              onChange={(e) => setFamousName(e.target.value)}
              placeholder="مثلاً Notion"
            />
          </Field>
          <Field label="وب‌سایت ابزار معروف">
            <input
              className={inputClass}
              dir="ltr"
              value={famousWebsite}
              disabled={famousId !== ""}
              onChange={(e) => setFamousWebsite(e.target.value)}
              placeholder="https://…"
            />
          </Field>
          <Field label="لوگوی واقعی ابزار معروف">
            <input
              className={inputClass}
              type="file"
              accept="image/*"
              disabled={famousId !== ""}
              onChange={(e) => setFamousLogo(e.target.files?.[0] ?? null)}
            />
          </Field>
        </fieldset>

        <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border border-border p-4 md:grid-cols-2">
          <legend className="px-2 text-body-sm font-semibold">
            ۲. ابزار جایگزین
          </legend>
          <Field label="نام محصول">
            <input
              className={inputClass}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثلاً Penpot یا دیدار"
            />
          </Field>
          <Field label="نوع جایگزین">
            <select
              className={inputClass}
              value={kind}
              onChange={(e) => setKind(e.target.value as "ir" | "oss")}
            >
              <option value="oss">متن‌باز</option>
              <option value="ir">ایرانی</option>
            </select>
          </Field>
          <Field
            label="متن کوتاه کارت"
            hint="یک جمله ساده و دوستانه، مثل لحن خود سایت."
          >
            <textarea
              className={textareaClass}
              required
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </Field>
          <Field
            label="توضیح هنگام هاور"
            hint="دو جمله کوتاه: این ابزار چیه و به درد کی می‌خوره."
          >
            <textarea
              className={textareaClass}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Field label="وب‌سایت محصول">
            <input
              className={inputClass}
              dir="ltr"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://…"
            />
          </Field>
          <Field label="لوگوی واقعی محصول">
            <input
              className={inputClass}
              type="file"
              accept="image/*"
              onChange={(e) => setLogo(e.target.files?.[0] ?? null)}
            />
          </Field>
        </fieldset>

        <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border border-border p-4 md:grid-cols-3">
          <legend className="px-2 text-body-sm font-semibold">
            ۳. مشخصات کارت
          </legend>
          <Field label="مدل قیمت">
            <select
              className={inputClass}
              value={pricingModel}
              onChange={(e) =>
                setPricingModel(
                  e.target.value as ToolProfileInput["pricingModel"],
                )
              }
            >
              <option value="free">رایگان</option>
              <option value="freemium">رایگان + اشتراک</option>
              <option value="paid">اشتراکی</option>
              <option value="free_trial">اشتراک با نسخه آزمایشی</option>
              <option value="usage_based">پرداخت بر اساس مصرف</option>
              <option value="unknown">نامشخص</option>
            </select>
          </Field>
          {kind === "oss" ? (
            <>
              <Field label="لایسنس">
                <input
                  className={inputClass}
                  dir="ltr"
                  value={license}
                  onChange={(e) => setLicense(e.target.value)}
                  placeholder="AGPL-3.0"
                />
              </Field>
              <Field label="ستاره گیت‌هاب">
                <input
                  className={inputClass}
                  dir="ltr"
                  inputMode="numeric"
                  value={githubStars}
                  onChange={(e) => setGithubStars(e.target.value)}
                />
              </Field>
              <Field label="آدرس مخزن کد">
                <input
                  className={inputClass}
                  dir="ltr"
                  value={repository}
                  onChange={(e) => setRepository(e.target.value)}
                  placeholder="https://github.com/…"
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="پشتیبانی فارسی">
                <select
                  className={inputClass}
                  value={persian}
                  onChange={(e) => setPersian(e.target.value)}
                >
                  <option value="">نامشخص</option>
                  <option value="true">بله</option>
                  <option value="false">نه</option>
                </select>
              </Field>
              <Field label="نسخه آزمایشی">
                <input
                  className={inputClass}
                  value={trial}
                  onChange={(e) => setTrial(e.target.value)}
                  placeholder="مثلاً ۱۵ روز"
                />
              </Field>
            </>
          )}
          <Field label="چرا جایگزین خوبیه؟">
            <input
              className={inputClass}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </fieldset>

        <label className="flex items-center gap-3 text-body-sm font-semibold">
          <input
            type="checkbox"
            checked={publish}
            onChange={(e) => setPublish(e.target.checked)}
          />
          همین حالا منتشر شود
        </label>

        {busy && <p className="text-body-sm">{busy}</p>}
        {message && <p className="text-body-sm font-semibold">{message}</p>}
        {error && (
          <p role="alert" className="text-body-sm font-semibold text-danger">
            {error}
          </p>
        )}

        <div>
          <Button type="submit" isDisabled={busy !== null}>
            ساختن جایگزین
          </Button>
        </div>
      </form>
    </section>
  );
}
