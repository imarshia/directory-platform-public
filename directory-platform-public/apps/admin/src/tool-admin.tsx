import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, Chip } from "@heroui/react";
import type {
  ArticleTool,
  ToolAlternative,
  ToolComparison,
  ToolProfile,
  ToolSource,
} from "@directory/shared";
import {
  crud,
  toolsApi,
  type ArticleToolInput,
  type ToolAlternativeInput,
  type ToolProfileInput,
  type ToolSourceInput,
} from "./lib/api";

// Functional scaffold for the tool-discovery admin API. Final visual design
// is Arshia's Figma work; this only wires the existing API into the panel
// using the same classes and patterns as cms.tsx. Unknown values stay
// unknown (null / "unknown" / "not_verified"); nothing is invented here.

const inputClass =
  "mt-1 h-11 w-full rounded-lg border border-border bg-field px-3 text-body-sm";
const textareaClass =
  "mt-1 w-full rounded-lg border border-border bg-field px-3 py-2 text-body-sm";

type Message = { kind: "ok" | "error"; text: string } | null;

function errText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function Msg({ message }: { message: Message }) {
  if (!message) return null;
  return (
    <p
      role={message.kind === "error" ? "alert" : "status"}
      className={`mt-4 text-body-sm ${
        message.kind === "error" ? "font-semibold text-danger" : ""
      }`}
    >
      {message.text}
    </p>
  );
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
    <section className="mt-6 rounded-xl border border-border bg-surface p-5">
      <h2 className="text-h3 font-semibold">{title}</h2>
      {hint && <p className="mt-2 text-body-sm text-muted">{hint}</p>}
      {children}
    </section>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  dir,
  type,
  required,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  dir?: "ltr";
  type?: "text" | "date" | "number";
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-body-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        type={type ?? "text"}
        required={required}
        dir={dir}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
    </div>
  );
}

function TextAreaField({
  id,
  label,
  value,
  onChange,
  rows,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-body-sm font-semibold">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows ?? 3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={textareaClass}
      />
    </div>
  );
}

function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-body-sm font-semibold">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// Tri-state: "" means unknown (stored as null), never guessed.
function TriStateField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <SelectField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      options={[
        { value: "", label: "نامشخص" },
        { value: "true", label: "بله" },
        { value: "false", label: "نه" },
      ]}
    />
  );
}

const triToForm = (value: boolean | null | undefined): string =>
  value === null || value === undefined ? "" : value ? "true" : "false";
const triFromForm = (value: string): boolean | null =>
  value === "" ? null : value === "true";
const textOrNull = (value: string): string | null =>
  value.trim() === "" ? null : value.trim();
const listFromForm = (value: string): string[] =>
  value
    .split(/[,،]/)
    .map((item) => item.trim())
    .filter((item) => item !== "");

const statusOptions = [
  { value: "draft", label: "پیش‌نویس" },
  { value: "published", label: "منتشرشده" },
  { value: "archived", label: "بایگانی" },
];
const statusLabel = (value: string): string =>
  statusOptions.find((option) => option.value === value)?.label ?? value;

export interface ToolOption {
  id: string;
  name: string;
  status: string;
}

async function loadAllTools(): Promise<ToolOption[]> {
  const tools: ToolOption[] = [];
  let cursor: string | null = null;
  do {
    const data = await crud.list(
      `listings?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    for (const row of data.items) {
      if (row.type === "tool") {
        tools.push({
          id: row.id,
          name: String(row.name ?? row.slug ?? row.id),
          status: String(row.status ?? ""),
        });
      }
    }
    cursor = data.nextCursor ?? null;
  } while (cursor);
  return tools;
}

async function loadArticles(): Promise<{ id: string; title: string }[]> {
  const data = await crud.list("articles");
  return data.items.map((row) => ({
    id: row.id,
    title: String(row.title ?? row.slug ?? row.id),
  }));
}

const toolName = (tools: ToolOption[], id: string): string =>
  tools.find((tool) => tool.id === id)?.name ?? id;

// ---------------------------------------------------------------- profile

interface ProfileForm {
  documentationUrl: string;
  pricingModel: string;
  pricingUrl: string;
  pricingNotes: string;
  pricingVerifiedAt: string;
  isOpenSource: string;
  license: string;
  repositoryUrl: string;
  selfHosting: string;
  deploymentModel: string;
  platforms: string;
  languages: string;
  apiAvailable: string;
  originCountry: string;
  iranAvailability: string;
  persianSupport: string;
  paymentAccessibility: string;
  registrationLimitations: string;
  regionalRestrictions: string;
  iranNotes: string;
  iranVerifiedAt: string;
  verificationStatus: string;
  lastVerifiedAt: string;
  verificationNotes: string;
}

const emptyProfileForm: ProfileForm = {
  documentationUrl: "",
  pricingModel: "unknown",
  pricingUrl: "",
  pricingNotes: "",
  pricingVerifiedAt: "",
  isOpenSource: "",
  license: "",
  repositoryUrl: "",
  selfHosting: "",
  deploymentModel: "",
  platforms: "",
  languages: "",
  apiAvailable: "",
  originCountry: "",
  iranAvailability: "not_verified",
  persianSupport: "",
  paymentAccessibility: "",
  registrationLimitations: "",
  regionalRestrictions: "",
  iranNotes: "",
  iranVerifiedAt: "",
  verificationStatus: "draft",
  lastVerifiedAt: "",
  verificationNotes: "",
};

function profileToForm(profile: ToolProfile | null): ProfileForm {
  if (!profile) return emptyProfileForm;
  const date = (value: string | null | undefined) =>
    value ? value.slice(0, 10) : "";
  return {
    documentationUrl: profile.documentationUrl ?? "",
    pricingModel: profile.pricingModel,
    pricingUrl: profile.pricingUrl ?? "",
    pricingNotes: profile.pricingNotes ?? "",
    pricingVerifiedAt: date(profile.pricingVerifiedAt),
    isOpenSource: triToForm(profile.isOpenSource),
    license: profile.license ?? "",
    repositoryUrl: profile.repositoryUrl ?? "",
    selfHosting: triToForm(profile.selfHosting),
    deploymentModel: profile.deploymentModel ?? "",
    platforms: profile.platforms.join(", "),
    languages: profile.languages.join(", "),
    apiAvailable: triToForm(profile.apiAvailable),
    originCountry: profile.originCountry ?? "",
    iranAvailability: profile.iranAvailability,
    persianSupport: triToForm(profile.persianSupport),
    paymentAccessibility: profile.paymentAccessibility ?? "",
    registrationLimitations: profile.registrationLimitations ?? "",
    regionalRestrictions: profile.regionalRestrictions ?? "",
    iranNotes: profile.iranNotes ?? "",
    iranVerifiedAt: date(profile.iranVerifiedAt),
    verificationStatus: profile.verificationStatus,
    lastVerifiedAt: date(profile.lastVerifiedAt),
    verificationNotes: profile.verificationNotes ?? "",
  };
}

function profileFromForm(form: ProfileForm): ToolProfileInput {
  return {
    documentationUrl: textOrNull(form.documentationUrl),
    pricingModel: form.pricingModel as ToolProfileInput["pricingModel"],
    pricingUrl: textOrNull(form.pricingUrl),
    pricingNotes: textOrNull(form.pricingNotes),
    pricingVerifiedAt: textOrNull(form.pricingVerifiedAt),
    isOpenSource: triFromForm(form.isOpenSource),
    license: textOrNull(form.license),
    repositoryUrl: textOrNull(form.repositoryUrl),
    selfHosting: triFromForm(form.selfHosting),
    deploymentModel: textOrNull(form.deploymentModel),
    platforms: listFromForm(form.platforms),
    languages: listFromForm(form.languages),
    apiAvailable: triFromForm(form.apiAvailable),
    originCountry: textOrNull(form.originCountry),
    iranAvailability:
      form.iranAvailability as ToolProfileInput["iranAvailability"],
    persianSupport: triFromForm(form.persianSupport),
    paymentAccessibility: textOrNull(form.paymentAccessibility),
    registrationLimitations: textOrNull(form.registrationLimitations),
    regionalRestrictions: textOrNull(form.regionalRestrictions),
    iranNotes: textOrNull(form.iranNotes),
    iranVerifiedAt: textOrNull(form.iranVerifiedAt),
    verificationStatus:
      form.verificationStatus as ToolProfileInput["verificationStatus"],
    lastVerifiedAt: textOrNull(form.lastVerifiedAt),
    verificationNotes: textOrNull(form.verificationNotes),
  };
}

const sourceTypeOptions = [
  { value: "official_website", label: "وب‌سایت رسمی" },
  { value: "official_documentation", label: "مستندات رسمی" },
  { value: "official_pricing", label: "قیمت‌گذاری رسمی" },
  { value: "official_repository", label: "مخزن رسمی کد" },
  { value: "official_announcement", label: "اطلاعیه رسمی" },
  { value: "independent_review", label: "بررسی مستقل" },
  { value: "other", label: "دیگر" },
];

interface SourceForm {
  url: string;
  title: string;
  sourceType: string;
  checkedAt: string;
  notes: string;
  fields: string;
  status: string;
}

const emptySourceForm: SourceForm = {
  url: "",
  title: "",
  sourceType: "official_website",
  checkedAt: "",
  notes: "",
  fields: "",
  status: "draft",
};

interface AlternativeForm {
  alternativeToolId: string;
  reason: string;
  useCase: string;
  differences: string;
  sortOrder: string;
  status: string;
}

const emptyAlternativeForm: AlternativeForm = {
  alternativeToolId: "",
  reason: "",
  useCase: "",
  differences: "",
  sortOrder: "0",
  status: "draft",
};

export function ToolAdminPanel({
  toolId,
  toolName: name,
}: {
  toolId: string;
  toolName: string;
}) {
  const [tools, setTools] = useState<ToolOption[]>([]);
  const [profileForm, setProfileForm] = useState<ProfileForm>(emptyProfileForm);
  const [profileExists, setProfileExists] = useState(false);
  const [sources, setSources] = useState<ToolSource[]>([]);
  const [sourceForm, setSourceForm] = useState<SourceForm>(emptySourceForm);
  const [alternatives, setAlternatives] = useState<ToolAlternative[]>([]);
  const [alternativeFor, setAlternativeFor] = useState<ToolAlternative[]>([]);
  const [alternativeForm, setAlternativeForm] =
    useState<AlternativeForm>(emptyAlternativeForm);
  const [editingAlternative, setEditingAlternative] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<Message>(null);
  const [sourceMessage, setSourceMessage] = useState<Message>(null);
  const [alternativeMessage, setAlternativeMessage] = useState<Message>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [profile, sourceData, alternativeData, allTools] =
        await Promise.all([
          toolsApi.getProfile(toolId),
          toolsApi.listSources(toolId),
          toolsApi.listAlternatives(toolId),
          loadAllTools(),
        ]);
      setProfileForm(profileToForm(profile.profile));
      setProfileExists(profile.profile !== null);
      setSources(sourceData.items);
      setAlternatives(alternativeData.alternatives);
      setAlternativeFor(alternativeData.alternativeFor);
      setTools(allTools);
    } catch (error) {
      setLoadError(errText(error, "دریافت اطلاعات ابزار ناموفق بود."));
    } finally {
      setLoading(false);
    }
  }, [toolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const setProfile = (patch: Partial<ProfileForm>) =>
    setProfileForm((current) => ({ ...current, ...patch }));

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setBusy("profile");
    setProfileMessage(null);
    try {
      const result = await toolsApi.saveProfile(
        toolId,
        profileFromForm(profileForm),
      );
      setProfileForm(profileToForm(result.profile));
      setProfileExists(result.profile !== null);
      setProfileMessage({
        kind: "ok",
        text: "پروفایل ابزار ذخیره شد. برای دیده شدن روی سایت عمومی، انتشار را بزن.",
      });
    } catch (error) {
      setProfileMessage({
        kind: "error",
        text: `ذخیره پروفایل ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    } finally {
      setBusy(null);
    }
  }

  async function addSource(event: FormEvent) {
    event.preventDefault();
    setBusy("source");
    setSourceMessage(null);
    const body: ToolSourceInput = {
      url: sourceForm.url.trim(),
      title: sourceForm.title.trim(),
      sourceType: sourceForm.sourceType as ToolSourceInput["sourceType"],
      checkedAt: textOrNull(sourceForm.checkedAt),
      notes: textOrNull(sourceForm.notes),
      fields: listFromForm(sourceForm.fields),
      status: sourceForm.status as ToolSourceInput["status"],
    };
    try {
      await toolsApi.addSource(toolId, body);
      setSourceForm(emptySourceForm);
      setSources((await toolsApi.listSources(toolId)).items);
      setSourceMessage({ kind: "ok", text: "منبع افزوده شد." });
    } catch (error) {
      setSourceMessage({
        kind: "error",
        text: `افزودن منبع ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    } finally {
      setBusy(null);
    }
  }

  async function removeSource(source: ToolSource) {
    if (!confirm(`منبع «${source.title}» حذف شود؟`)) return;
    setSourceMessage(null);
    try {
      await toolsApi.removeSource(toolId, source.id);
      setSources((await toolsApi.listSources(toolId)).items);
      setSourceMessage({ kind: "ok", text: "منبع حذف شد." });
    } catch (error) {
      setSourceMessage({
        kind: "error",
        text: `حذف منبع ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    }
  }

  const alternativeCandidates = tools.filter(
    (tool) =>
      tool.id !== toolId &&
      (editingAlternative === tool.id ||
        !alternatives.some((alt) => alt.alternativeToolId === tool.id)),
  );

  async function saveAlternative(event: FormEvent) {
    event.preventDefault();
    if (!alternativeForm.alternativeToolId) {
      setAlternativeMessage({
        kind: "error",
        text: "اول یک ابزار جایگزین از لیست انتخاب کن.",
      });
      return;
    }
    setBusy("alternative");
    setAlternativeMessage(null);
    const body: ToolAlternativeInput = {
      alternativeToolId: alternativeForm.alternativeToolId,
      reason: textOrNull(alternativeForm.reason),
      useCase: textOrNull(alternativeForm.useCase),
      differences: textOrNull(alternativeForm.differences),
      sortOrder: Math.max(0, Number(alternativeForm.sortOrder) || 0),
      status: alternativeForm.status as ToolAlternativeInput["status"],
    };
    try {
      if (editingAlternative) await toolsApi.updateAlternative(toolId, body);
      else await toolsApi.addAlternative(toolId, body);
      const data = await toolsApi.listAlternatives(toolId);
      setAlternatives(data.alternatives);
      setAlternativeFor(data.alternativeFor);
      setAlternativeForm(emptyAlternativeForm);
      setEditingAlternative(null);
      setAlternativeMessage({
        kind: "ok",
        text: editingAlternative ? "جایگزین ویرایش شد." : "جایگزین افزوده شد.",
      });
    } catch (error) {
      setAlternativeMessage({
        kind: "error",
        text: `ذخیره جایگزین ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    } finally {
      setBusy(null);
    }
  }

  function startEditAlternative(alt: ToolAlternative) {
    setEditingAlternative(alt.alternativeToolId);
    setAlternativeForm({
      alternativeToolId: alt.alternativeToolId,
      reason: alt.reason ?? "",
      useCase: alt.useCase ?? "",
      differences: alt.differences ?? "",
      sortOrder: String(alt.sortOrder),
      status: alt.status,
    });
  }

  async function removeAlternative(alt: ToolAlternative) {
    if (
      !confirm(
        `«${toolName(tools, alt.alternativeToolId)}» از جایگزین‌های این ابزار حذف شود؟`,
      )
    )
      return;
    setAlternativeMessage(null);
    try {
      await toolsApi.removeAlternative(toolId, alt.alternativeToolId);
      const data = await toolsApi.listAlternatives(toolId);
      setAlternatives(data.alternatives);
      setAlternativeFor(data.alternativeFor);
      if (editingAlternative === alt.alternativeToolId) {
        setEditingAlternative(null);
        setAlternativeForm(emptyAlternativeForm);
      }
      setAlternativeMessage({ kind: "ok", text: "جایگزین حذف شد." });
    } catch (error) {
      setAlternativeMessage({
        kind: "error",
        text: `حذف جایگزین ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    }
  }

  if (loading) {
    return (
      <Section title={`اطلاعات تخصصی ابزار: ${name}`}>
        <p className="mt-3 text-body-sm text-muted">در حال دریافت...</p>
      </Section>
    );
  }
  if (loadError) {
    return (
      <Section title={`اطلاعات تخصصی ابزار: ${name}`}>
        <p role="alert" className="mt-3 text-body-sm font-semibold text-danger">
          دریافت اطلاعات ابزار ناموفق بود: {loadError}
        </p>
        <Button size="sm" className="mt-3" onPress={() => void load()}>
          تلاش دوباره
        </Button>
      </Section>
    );
  }

  return (
    <>
      <Section
        title={`پروفایل ابزار: ${name}`}
        hint={
          profileExists
            ? "خالی گذاشتن یک فیلد یعنی نامشخص؛ چیزی حدس زده نمی‌شود. آدرس‌ها باید https باشند."
            : "هنوز پروفایلی برای این ابزار ثبت نشده است. خالی گذاشتن یک فیلد یعنی نامشخص؛ چیزی حدس زده نمی‌شود. آدرس‌ها باید https باشند."
        }
      >
        <form onSubmit={saveProfile}>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <SelectField
              id="tool-pricing-model"
              label="مدل قیمت‌گذاری"
              value={profileForm.pricingModel}
              onChange={(value) => setProfile({ pricingModel: value })}
              options={[
                { value: "unknown", label: "نامشخص" },
                { value: "free", label: "رایگان" },
                { value: "freemium", label: "رایگان با امکانات پولی" },
                { value: "paid", label: "پولی" },
                { value: "free_trial", label: "دوره آزمایشی رایگان" },
                { value: "usage_based", label: "بر اساس مصرف" },
              ]}
            />
            <TextField
              id="tool-pricing-url"
              label="آدرس صفحه قیمت‌ها"
              dir="ltr"
              value={profileForm.pricingUrl}
              onChange={(value) => setProfile({ pricingUrl: value })}
            />
            <TextAreaField
              id="tool-pricing-notes"
              label="توضیح قیمت‌گذاری"
              value={profileForm.pricingNotes}
              onChange={(value) => setProfile({ pricingNotes: value })}
            />
            <TextField
              id="tool-pricing-verified-at"
              label="تاریخ بررسی قیمت"
              type="date"
              value={profileForm.pricingVerifiedAt}
              onChange={(value) => setProfile({ pricingVerifiedAt: value })}
            />
            <TextField
              id="tool-documentation-url"
              label="آدرس مستندات"
              dir="ltr"
              value={profileForm.documentationUrl}
              onChange={(value) => setProfile({ documentationUrl: value })}
            />
            <TriStateField
              id="tool-open-source"
              label="متن‌باز است؟"
              value={profileForm.isOpenSource}
              onChange={(value) => setProfile({ isOpenSource: value })}
            />
            <TextField
              id="tool-license"
              label="لایسنس"
              dir="ltr"
              value={profileForm.license}
              onChange={(value) => setProfile({ license: value })}
            />
            <TextField
              id="tool-repository-url"
              label="آدرس مخزن کد"
              dir="ltr"
              value={profileForm.repositoryUrl}
              onChange={(value) => setProfile({ repositoryUrl: value })}
            />
            <TriStateField
              id="tool-self-hosting"
              label="نصب روی سرور خود کاربر ممکن است؟"
              value={profileForm.selfHosting}
              onChange={(value) => setProfile({ selfHosting: value })}
            />
            <TextField
              id="tool-deployment-model"
              label="مدل استقرار"
              value={profileForm.deploymentModel}
              onChange={(value) => setProfile({ deploymentModel: value })}
            />
            <TextField
              id="tool-platforms"
              label="پلتفرم‌ها (با ویرگول جدا کن)"
              value={profileForm.platforms}
              onChange={(value) => setProfile({ platforms: value })}
              placeholder="Web, Windows, Android"
            />
            <TextField
              id="tool-languages"
              label="زبان‌ها (با ویرگول جدا کن)"
              value={profileForm.languages}
              onChange={(value) => setProfile({ languages: value })}
            />
            <TriStateField
              id="tool-api-available"
              label="API دارد؟"
              value={profileForm.apiAvailable}
              onChange={(value) => setProfile({ apiAvailable: value })}
            />
            <TextField
              id="tool-origin-country"
              label="کشور مبدا"
              value={profileForm.originCountry}
              onChange={(value) => setProfile({ originCountry: value })}
            />
            <SelectField
              id="tool-iran-availability"
              label="دسترسی از ایران"
              value={profileForm.iranAvailability}
              onChange={(value) => setProfile({ iranAvailability: value })}
              options={[
                { value: "not_verified", label: "بررسی‌نشده" },
                { value: "available", label: "در دسترس" },
                { value: "limited", label: "محدود" },
                { value: "unavailable", label: "در دسترس نیست" },
              ]}
            />
            <TriStateField
              id="tool-persian-support"
              label="پشتیبانی فارسی دارد؟"
              value={profileForm.persianSupport}
              onChange={(value) => setProfile({ persianSupport: value })}
            />
            <TextAreaField
              id="tool-payment-accessibility"
              label="دسترسی به پرداخت"
              value={profileForm.paymentAccessibility}
              onChange={(value) => setProfile({ paymentAccessibility: value })}
            />
            <TextAreaField
              id="tool-registration-limitations"
              label="محدودیت ثبت‌نام"
              value={profileForm.registrationLimitations}
              onChange={(value) =>
                setProfile({ registrationLimitations: value })
              }
            />
            <TextAreaField
              id="tool-regional-restrictions"
              label="محدودیت‌های منطقه‌ای"
              value={profileForm.regionalRestrictions}
              onChange={(value) => setProfile({ regionalRestrictions: value })}
            />
            <TextAreaField
              id="tool-iran-notes"
              label="توضیح دسترسی ایران"
              value={profileForm.iranNotes}
              onChange={(value) => setProfile({ iranNotes: value })}
            />
            <TextField
              id="tool-iran-verified-at"
              label="تاریخ بررسی دسترسی ایران"
              type="date"
              value={profileForm.iranVerifiedAt}
              onChange={(value) => setProfile({ iranVerifiedAt: value })}
            />
            <SelectField
              id="tool-verification-status"
              label="وضعیت بررسی پروفایل"
              value={profileForm.verificationStatus}
              onChange={(value) => setProfile({ verificationStatus: value })}
              options={[
                { value: "draft", label: "پیش‌نویس" },
                { value: "needs_review", label: "نیازمند بررسی" },
                { value: "verified", label: "بررسی‌شده" },
              ]}
            />
            <TextField
              id="tool-last-verified-at"
              label="آخرین تاریخ بررسی"
              type="date"
              value={profileForm.lastVerifiedAt}
              onChange={(value) => setProfile({ lastVerifiedAt: value })}
            />
            <TextAreaField
              id="tool-verification-notes"
              label="توضیح بررسی"
              value={profileForm.verificationNotes}
              onChange={(value) => setProfile({ verificationNotes: value })}
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            isDisabled={busy === "profile"}
            className="mt-5 h-11"
          >
            {busy === "profile" ? "در حال ذخیره..." : "ذخیره پروفایل ابزار"}
          </Button>
          <Msg message={profileMessage} />
        </form>
      </Section>

      <Section
        title="منابع این ابزار"
        hint="منبعی که اطلاعات از آن آمده است. فقط افزودن و حذف دارد؛ برای اصلاح، حذف و دوباره اضافه کن."
      >
        {sources.length === 0 ? (
          <p className="mt-3 text-body-sm text-muted">
            هنوز منبعی ثبت نشده است.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {sources.map((source) => (
              <li
                key={source.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div className="text-body-sm">
                  <p className="font-semibold">
                    {source.title}{" "}
                    <Chip size="sm" variant="soft">
                      {statusLabel(source.status)}
                    </Chip>
                  </p>
                  <p dir="ltr" className="mt-1 text-muted">
                    {source.url}
                  </p>
                  <p className="mt-1 text-muted">
                    {
                      sourceTypeOptions.find(
                        (option) => option.value === source.sourceType,
                      )?.label
                    }
                    {source.checkedAt
                      ? ` · بررسی: ${source.checkedAt.slice(0, 10)}`
                      : " · تاریخ بررسی ثبت نشده"}
                    {source.fields.length > 0
                      ? ` · فیلدها: ${source.fields.join("، ")}`
                      : ""}
                  </p>
                  {source.notes && <p className="mt-1">{source.notes}</p>}
                </div>
                <Button
                  size="sm"
                  variant="danger-soft"
                  onPress={() => void removeSource(source)}
                >
                  حذف
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addSource}>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <TextField
              id="tool-source-title"
              label="عنوان منبع"
              required
              value={sourceForm.title}
              onChange={(value) =>
                setSourceForm({ ...sourceForm, title: value })
              }
            />
            <TextField
              id="tool-source-url"
              label="آدرس منبع (https)"
              dir="ltr"
              required
              value={sourceForm.url}
              onChange={(value) => setSourceForm({ ...sourceForm, url: value })}
            />
            <SelectField
              id="tool-source-type"
              label="نوع منبع"
              value={sourceForm.sourceType}
              onChange={(value) =>
                setSourceForm({ ...sourceForm, sourceType: value })
              }
              options={sourceTypeOptions}
            />
            <TextField
              id="tool-source-checked-at"
              label="تاریخ بررسی منبع"
              type="date"
              value={sourceForm.checkedAt}
              onChange={(value) =>
                setSourceForm({ ...sourceForm, checkedAt: value })
              }
            />
            <TextField
              id="tool-source-fields"
              label="فیلدهای گرفته‌شده از این منبع (با ویرگول جدا کن)"
              value={sourceForm.fields}
              onChange={(value) =>
                setSourceForm({ ...sourceForm, fields: value })
              }
              placeholder="pricing, license"
            />
            <SelectField
              id="tool-source-status"
              label="وضعیت انتشار منبع"
              value={sourceForm.status}
              onChange={(value) =>
                setSourceForm({ ...sourceForm, status: value })
              }
              options={statusOptions}
            />
            <TextAreaField
              id="tool-source-notes"
              label="توضیح منبع"
              value={sourceForm.notes}
              onChange={(value) =>
                setSourceForm({ ...sourceForm, notes: value })
              }
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            isDisabled={busy === "source"}
            className="mt-5 h-11"
          >
            {busy === "source" ? "در حال افزودن..." : "افزودن منبع"}
          </Button>
          <Msg message={sourceMessage} />
        </form>
      </Section>

      <Section
        title="جایگزین‌های این ابزار"
        hint="جایگزین فقط از بین ابزارهای موجود در دایرکتوری انتخاب می‌شود؛ اول خود ابزار جایگزین را در موارد دایرکتوری بساز."
      >
        {alternatives.length === 0 ? (
          <p className="mt-3 text-body-sm text-muted">
            هنوز جایگزینی ثبت نشده است.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {alternatives.map((alt) => (
              <li
                key={alt.alternativeToolId}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div className="text-body-sm">
                  <p className="font-semibold">
                    {toolName(tools, alt.alternativeToolId)}{" "}
                    <Chip size="sm" variant="soft">
                      {statusLabel(alt.status)}
                    </Chip>
                  </p>
                  {alt.reason && <p className="mt-1">دلیل: {alt.reason}</p>}
                  {alt.useCase && (
                    <p className="mt-1">کاربرد مناسب: {alt.useCase}</p>
                  )}
                  {alt.differences && (
                    <p className="mt-1">تفاوت‌ها: {alt.differences}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onPress={() => startEditAlternative(alt)}>
                    ویرایش
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-soft"
                    onPress={() => void removeAlternative(alt)}
                  >
                    حذف
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {alternativeFor.length > 0 && (
          <p className="mt-4 text-body-sm text-muted">
            این ابزار به‌عنوان جایگزین برای این‌ها ثبت شده است:{" "}
            {alternativeFor
              .map((alt) => toolName(tools, alt.toolId))
              .join("، ")}
            . ویرایش آن رابطه از صفحه همان ابزار انجام می‌شود.
          </p>
        )}
        <form onSubmit={saveAlternative}>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <SelectField
              id="tool-alternative-id"
              label="ابزار جایگزین"
              value={alternativeForm.alternativeToolId}
              disabled={editingAlternative !== null}
              onChange={(value) =>
                setAlternativeForm({
                  ...alternativeForm,
                  alternativeToolId: value,
                })
              }
              options={[
                { value: "", label: "انتخاب کن..." },
                ...alternativeCandidates.map((tool) => ({
                  value: tool.id,
                  label: `${tool.name} (${statusLabel(tool.status)})`,
                })),
              ]}
            />
            <SelectField
              id="tool-alternative-status"
              label="وضعیت انتشار رابطه"
              value={alternativeForm.status}
              onChange={(value) =>
                setAlternativeForm({ ...alternativeForm, status: value })
              }
              options={statusOptions}
            />
            <TextAreaField
              id="tool-alternative-reason"
              label="دلیل پیشنهاد این جایگزین"
              value={alternativeForm.reason}
              onChange={(value) =>
                setAlternativeForm({ ...alternativeForm, reason: value })
              }
            />
            <TextAreaField
              id="tool-alternative-use-case"
              label="برای چه کاربردی مناسب‌تر است؟"
              value={alternativeForm.useCase}
              onChange={(value) =>
                setAlternativeForm({ ...alternativeForm, useCase: value })
              }
            />
            <TextAreaField
              id="tool-alternative-differences"
              label="تفاوت‌های مهم"
              value={alternativeForm.differences}
              onChange={(value) =>
                setAlternativeForm({ ...alternativeForm, differences: value })
              }
            />
            <TextField
              id="tool-alternative-sort"
              label="ترتیب نمایش"
              type="number"
              value={alternativeForm.sortOrder}
              onChange={(value) =>
                setAlternativeForm({ ...alternativeForm, sortOrder: value })
              }
            />
          </div>
          {alternativeCandidates.length === 0 && !editingAlternative && (
            <p className="mt-3 text-body-sm text-muted">
              ابزار دیگری برای انتخاب نیست؛ یا همه قبلا اضافه شده‌اند یا هنوز
              ابزار دومی ساخته نشده است.
            </p>
          )}
          <div className="mt-5 flex gap-2">
            <Button
              type="submit"
              variant="primary"
              isDisabled={busy === "alternative"}
              className="h-11"
            >
              {busy === "alternative"
                ? "در حال ذخیره..."
                : editingAlternative
                  ? "ذخیره ویرایش جایگزین"
                  : "افزودن جایگزین"}
            </Button>
            {editingAlternative && (
              <Button
                className="h-11"
                onPress={() => {
                  setEditingAlternative(null);
                  setAlternativeForm(emptyAlternativeForm);
                }}
              >
                لغو ویرایش
              </Button>
            )}
          </div>
          <Msg message={alternativeMessage} />
        </form>
      </Section>
    </>
  );
}

// ------------------------------------------------------------ article tools

const relationOptions = [
  { value: "reviewed", label: "بررسی‌شده در مقاله" },
  { value: "compared", label: "مقایسه‌شده در مقاله" },
  { value: "recommended", label: "پیشنهادشده در مقاله" },
  { value: "alternative", label: "جایگزین مطرح‌شده در مقاله" },
  { value: "mentioned", label: "فقط نام برده شده" },
];

interface ArticleToolRow {
  toolId: string;
  relation: string;
  sortOrder: string;
  note: string;
}

export function ArticleToolsPanel({ articleId }: { articleId: string }) {
  const [tools, setTools] = useState<ToolOption[]>([]);
  const [rows, setRows] = useState<ArticleToolRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [data, allTools] = await Promise.all([
        toolsApi.getArticleTools(articleId),
        loadAllTools(),
      ]);
      setTools(allTools);
      setRows(
        data.items.map((item: ArticleTool) => ({
          toolId: item.toolId,
          relation: item.relation,
          sortOrder: String(item.sortOrder),
          note: item.note ?? "",
        })),
      );
    } catch (error) {
      setLoadError(errText(error, "دریافت ابزارهای مقاله ناموفق بود."));
    } finally {
      setLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    const seen = new Set<string>();
    for (const row of rows) {
      const key = `${row.toolId}:${row.relation}`;
      if (!row.toolId || seen.has(key)) {
        setMessage({
          kind: "error",
          text: "هر ترکیب ابزار و نوع رابطه فقط یک بار می‌تواند بیاید و ابزار باید انتخاب شده باشد.",
        });
        return;
      }
      seen.add(key);
    }
    setBusy(true);
    setMessage(null);
    const body: ArticleToolInput[] = rows.map((row) => ({
      toolId: row.toolId,
      relation: row.relation as ArticleToolInput["relation"],
      sortOrder: Math.max(0, Number(row.sortOrder) || 0),
      note: textOrNull(row.note),
    }));
    try {
      const result = await toolsApi.saveArticleTools(articleId, body);
      setMessage({
        kind: "ok",
        text: `ابزارهای مقاله ذخیره شد (${result.count} مورد). برای دیده شدن روی سایت عمومی، انتشار را بزن.`,
      });
    } catch (error) {
      setMessage({
        kind: "error",
        text: `ذخیره ابزارهای مقاله ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="ابزارهای این مقاله"
      hint="ابزارهایی که این مقاله بررسی، مقایسه یا پیشنهاد می‌کند. ذخیره، کل فهرست را جایگزین می‌کند؛ خالی ذخیره کردن یعنی حذف همه اتصال‌ها."
    >
      {loading ? (
        <p className="mt-3 text-body-sm text-muted">در حال دریافت...</p>
      ) : loadError ? (
        <>
          <p
            role="alert"
            className="mt-3 text-body-sm font-semibold text-danger"
          >
            دریافت ابزارهای مقاله ناموفق بود: {loadError}
          </p>
          <Button size="sm" className="mt-3" onPress={() => void load()}>
            تلاش دوباره
          </Button>
        </>
      ) : (
        <form onSubmit={save}>
          {rows.length === 0 && (
            <p className="mt-3 text-body-sm text-muted">
              هنوز ابزاری به این مقاله وصل نشده است.
            </p>
          )}
          <div className="mt-4 space-y-3">
            {rows.map((row, index) => (
              <div
                key={index}
                className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-[1fr_1fr_120px_1fr_auto]"
              >
                <SelectField
                  id={`article-tool-${index}`}
                  label="ابزار"
                  value={row.toolId}
                  onChange={(value) =>
                    setRows(
                      rows.map((r, i) =>
                        i === index ? { ...r, toolId: value } : r,
                      ),
                    )
                  }
                  options={[
                    { value: "", label: "انتخاب کن..." },
                    ...tools.map((tool) => ({
                      value: tool.id,
                      label: `${tool.name} (${statusLabel(tool.status)})`,
                    })),
                  ]}
                />
                <SelectField
                  id={`article-tool-relation-${index}`}
                  label="نوع رابطه"
                  value={row.relation}
                  onChange={(value) =>
                    setRows(
                      rows.map((r, i) =>
                        i === index ? { ...r, relation: value } : r,
                      ),
                    )
                  }
                  options={relationOptions}
                />
                <TextField
                  id={`article-tool-sort-${index}`}
                  label="ترتیب"
                  type="number"
                  value={row.sortOrder}
                  onChange={(value) =>
                    setRows(
                      rows.map((r, i) =>
                        i === index ? { ...r, sortOrder: value } : r,
                      ),
                    )
                  }
                />
                <TextField
                  id={`article-tool-note-${index}`}
                  label="توضیح کوتاه"
                  value={row.note}
                  onChange={(value) =>
                    setRows(
                      rows.map((r, i) =>
                        i === index ? { ...r, note: value } : r,
                      ),
                    )
                  }
                />
                <div className="flex items-end">
                  <Button
                    size="sm"
                    variant="danger-soft"
                    onPress={() => setRows(rows.filter((_, i) => i !== index))}
                  >
                    حذف
                  </Button>
                </div>
              </div>
            ))}
          </div>
          {tools.length === 0 && (
            <p className="mt-3 text-body-sm text-muted">
              هنوز ابزاری در دایرکتوری نیست؛ اول در موارد دایرکتوری یک مورد از
              نوع ابزار بساز.
            </p>
          )}
          <div className="mt-5 flex gap-2">
            <Button
              className="h-11"
              isDisabled={tools.length === 0}
              onPress={() =>
                setRows([
                  ...rows,
                  {
                    toolId: tools[0]?.id ?? "",
                    relation: "mentioned",
                    sortOrder: String(rows.length),
                    note: "",
                  },
                ])
              }
            >
              افزودن ابزار
            </Button>
            <Button
              type="submit"
              variant="primary"
              isDisabled={busy}
              className="h-11"
            >
              {busy ? "در حال ذخیره..." : "ذخیره ابزارهای مقاله"}
            </Button>
          </div>
          <Msg message={message} />
        </form>
      )}
    </Section>
  );
}

// -------------------------------------------------------------- comparisons

interface CriterionRow {
  key: string;
  label: string;
  note: string;
  sortOrder: string;
  values: Record<string, string>;
}

interface ComparisonForm {
  articleId: string;
  title: string;
  introduction: string;
  toolIds: string[];
  criteria: CriterionRow[];
  preferredUseCases: string;
  limitations: string;
  status: string;
  lastReviewedAt: string;
}

const emptyComparisonForm: ComparisonForm = {
  articleId: "",
  title: "",
  introduction: "",
  toolIds: [],
  criteria: [],
  preferredUseCases: "",
  limitations: "",
  status: "draft",
  lastReviewedAt: "",
};

function comparisonToForm(comparison: ToolComparison): ComparisonForm {
  return {
    articleId: comparison.articleId ?? "",
    title: comparison.title,
    introduction: comparison.introduction ?? "",
    toolIds: comparison.toolIds,
    criteria: comparison.criteria.map((criterion) => ({
      key: criterion.key,
      label: criterion.label,
      note: criterion.note ?? "",
      sortOrder: String(criterion.sortOrder),
      values: Object.fromEntries(
        Object.entries(criterion.values).map(([toolId, value]) => [
          toolId,
          value ?? "",
        ]),
      ),
    })),
    preferredUseCases: comparison.preferredUseCases ?? "",
    limitations: comparison.limitations ?? "",
    status: comparison.status,
    lastReviewedAt: comparison.lastReviewedAt
      ? comparison.lastReviewedAt.slice(0, 10)
      : "",
  };
}

export function ComparisonsPage() {
  const [items, setItems] = useState<ToolComparison[]>([]);
  const [tools, setTools] = useState<ToolOption[]>([]);
  const [articles, setArticles] = useState<{ id: string; title: string }[]>([]);
  const [form, setForm] = useState<ComparisonForm>(emptyComparisonForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [data, allTools, allArticles] = await Promise.all([
        toolsApi.listComparisons(),
        loadAllTools(),
        loadArticles(),
      ]);
      setItems(data.items);
      setTools(allTools);
      setArticles(allArticles);
    } catch (error) {
      setLoadError(errText(error, "دریافت مقایسه‌ها ناموفق بود."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (patch: Partial<ComparisonForm>) =>
    setForm((current) => ({ ...current, ...patch }));

  function toggleTool(toolId: string, checked: boolean) {
    set({
      toolIds: checked
        ? [...form.toolIds, toolId]
        : form.toolIds.filter((id) => id !== toolId),
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (form.toolIds.length < 2 || form.toolIds.length > 10) {
      setMessage({
        kind: "error",
        text: "برای مقایسه بین ۲ تا ۱۰ ابزار انتخاب کن.",
      });
      return;
    }
    for (const criterion of form.criteria) {
      if (
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(criterion.key.trim()) ||
        criterion.key.trim().length < 2 ||
        criterion.label.trim().length < 2
      ) {
        setMessage({
          kind: "error",
          text: "هر معیار باید کلید لاتین کوچک با خط تیره (مثل pricing-model) و عنوان داشته باشد.",
        });
        return;
      }
    }
    setBusy(true);
    setMessage(null);
    const body = {
      articleId: form.articleId === "" ? null : form.articleId,
      title: form.title.trim(),
      introduction: textOrNull(form.introduction),
      toolIds: form.toolIds,
      criteria: form.criteria.map((criterion) => ({
        key: criterion.key.trim(),
        label: criterion.label.trim(),
        note: textOrNull(criterion.note),
        sortOrder: Math.max(0, Number(criterion.sortOrder) || 0),
        values: Object.fromEntries(
          form.toolIds.map((toolId) => [
            toolId,
            textOrNull(criterion.values[toolId] ?? ""),
          ]),
        ),
      })),
      preferredUseCases: textOrNull(form.preferredUseCases),
      limitations: textOrNull(form.limitations),
      status: form.status as ToolComparison["status"],
      lastReviewedAt: textOrNull(form.lastReviewedAt),
    };
    try {
      if (editingId) await toolsApi.updateComparison(editingId, body);
      else await toolsApi.createComparison(body);
      setForm(emptyComparisonForm);
      setEditingId(null);
      setItems((await toolsApi.listComparisons()).items);
      setMessage({
        kind: "ok",
        text: editingId
          ? "مقایسه ویرایش شد. برای دیده شدن روی سایت عمومی، انتشار را بزن."
          : "مقایسه ساخته شد. برای دیده شدن روی سایت عمومی، انتشار را بزن.",
      });
    } catch (error) {
      setMessage({
        kind: "error",
        text: `ذخیره مقایسه ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    } finally {
      setBusy(false);
    }
  }

  async function remove(comparison: ToolComparison) {
    if (!confirm(`مقایسه «${comparison.title}» حذف شود؟`)) return;
    setMessage(null);
    try {
      await toolsApi.removeComparison(comparison.id);
      if (editingId === comparison.id) {
        setEditingId(null);
        setForm(emptyComparisonForm);
      }
      setItems((await toolsApi.listComparisons()).items);
      setMessage({ kind: "ok", text: "مقایسه حذف شد." });
    } catch (error) {
      setMessage({
        kind: "error",
        text: `حذف مقایسه ناموفق بود: ${errText(error, "خطای نامشخص")}`,
      });
    }
  }

  return (
    <>
      <h1 className="text-h1 font-bold">مقایسه ابزارها</h1>
      <p className="mt-2 text-body-sm text-muted">
        مقایسه بین ۲ تا ۱۰ ابزار موجود. مقدار خالی هر معیار یعنی نامشخص و
        همان‌طور نمایش داده می‌شود؛ چیزی حدس زده نمی‌شود.
      </p>
      {loading && (
        <p className="mt-6 text-body-sm text-muted">در حال دریافت...</p>
      )}
      {loadError && (
        <p role="alert" className="mt-6 text-body-sm font-semibold text-danger">
          دریافت مقایسه‌ها ناموفق بود: {loadError}
        </p>
      )}
      {!loading && !loadError && (
        <>
          <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full min-w-[560px] text-body-sm">
              <thead className="bg-surface-2 text-right">
                <tr>
                  <th className="px-4 py-3 font-semibold">عنوان</th>
                  <th className="px-4 py-3 font-semibold">ابزارها</th>
                  <th className="px-4 py-3 font-semibold">وضعیت</th>
                  <th className="px-4 py-3 font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {items.map((comparison) => (
                  <tr key={comparison.id} className="border-t border-border">
                    <td className="px-4 py-3 font-semibold">
                      {comparison.title}
                    </td>
                    <td className="px-4 py-3">
                      {comparison.toolIds
                        .map((id) => toolName(tools, id))
                        .join("، ")}
                    </td>
                    <td className="px-4 py-3">
                      <Chip size="sm" variant="soft">
                        {statusLabel(comparison.status)}
                      </Chip>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onPress={() => {
                            setEditingId(comparison.id);
                            setForm(comparisonToForm(comparison));
                          }}
                        >
                          ویرایش
                        </Button>
                        <Button
                          size="sm"
                          variant="danger-soft"
                          onPress={() => void remove(comparison)}
                        >
                          حذف
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-10 text-center text-muted"
                    >
                      هنوز مقایسه‌ای ساخته نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={save}
            className="mt-6 rounded-xl border border-border bg-surface p-5"
          >
            <h2 className="text-h3 font-semibold">
              {editingId ? "ویرایش مقایسه" : "مقایسه تازه"}
            </h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <TextField
                id="comparison-title"
                label="عنوان مقایسه"
                required
                value={form.title}
                onChange={(value) => set({ title: value })}
              />
              <SelectField
                id="comparison-article"
                label="مقاله مرتبط (اختیاری)"
                value={form.articleId}
                onChange={(value) => set({ articleId: value })}
                options={[
                  { value: "", label: "بدون مقاله" },
                  ...articles.map((article) => ({
                    value: article.id,
                    label: article.title,
                  })),
                ]}
              />
              <TextAreaField
                id="comparison-introduction"
                label="مقدمه"
                value={form.introduction}
                onChange={(value) => set({ introduction: value })}
              />
              <TextAreaField
                id="comparison-preferred"
                label="هر ابزار برای چه کاربردی بهتر است؟"
                value={form.preferredUseCases}
                onChange={(value) => set({ preferredUseCases: value })}
              />
              <TextAreaField
                id="comparison-limitations"
                label="محدودیت‌های این مقایسه"
                value={form.limitations}
                onChange={(value) => set({ limitations: value })}
              />
              <SelectField
                id="comparison-status"
                label="وضعیت انتشار"
                value={form.status}
                onChange={(value) => set({ status: value })}
                options={statusOptions}
              />
              <TextField
                id="comparison-reviewed-at"
                label="تاریخ آخرین بررسی"
                type="date"
                value={form.lastReviewedAt}
                onChange={(value) => set({ lastReviewedAt: value })}
              />
            </div>

            <fieldset className="mt-5">
              <legend className="text-body-sm font-semibold">
                ابزارهای مقایسه (۲ تا ۱۰ مورد)
              </legend>
              {tools.length === 0 ? (
                <p className="mt-2 text-body-sm text-muted">
                  هنوز ابزاری در دایرکتوری نیست؛ اول در موارد دایرکتوری ابزار
                  بساز.
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-3">
                  {tools.map((tool) => (
                    <label
                      key={tool.id}
                      className="flex items-center gap-2 text-body-sm"
                    >
                      <input
                        type="checkbox"
                        checked={form.toolIds.includes(tool.id)}
                        onChange={(e) => toggleTool(tool.id, e.target.checked)}
                        className="h-5 w-5"
                      />
                      {tool.name} ({statusLabel(tool.status)})
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            <div className="mt-5 space-y-3">
              <p className="text-body-sm font-semibold">معیارهای مقایسه</p>
              {form.criteria.length === 0 && (
                <p className="text-body-sm text-muted">
                  هنوز معیاری اضافه نشده است.
                </p>
              )}
              {form.criteria.map((criterion, index) => (
                <div
                  key={index}
                  className="rounded-lg border border-border p-3"
                >
                  <div className="grid gap-3 md:grid-cols-[1fr_1fr_120px_auto]">
                    <TextField
                      id={`criterion-key-${index}`}
                      label="کلید معیار (لاتین)"
                      dir="ltr"
                      placeholder="pricing-model"
                      value={criterion.key}
                      onChange={(value) =>
                        set({
                          criteria: form.criteria.map((c, i) =>
                            i === index ? { ...c, key: value } : c,
                          ),
                        })
                      }
                    />
                    <TextField
                      id={`criterion-label-${index}`}
                      label="عنوان معیار"
                      value={criterion.label}
                      onChange={(value) =>
                        set({
                          criteria: form.criteria.map((c, i) =>
                            i === index ? { ...c, label: value } : c,
                          ),
                        })
                      }
                    />
                    <TextField
                      id={`criterion-sort-${index}`}
                      label="ترتیب"
                      type="number"
                      value={criterion.sortOrder}
                      onChange={(value) =>
                        set({
                          criteria: form.criteria.map((c, i) =>
                            i === index ? { ...c, sortOrder: value } : c,
                          ),
                        })
                      }
                    />
                    <div className="flex items-end">
                      <Button
                        size="sm"
                        variant="danger-soft"
                        onPress={() =>
                          set({
                            criteria: form.criteria.filter(
                              (_, i) => i !== index,
                            ),
                          })
                        }
                      >
                        حذف معیار
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3">
                    <TextField
                      id={`criterion-note-${index}`}
                      label="توضیح معیار (اختیاری)"
                      value={criterion.note}
                      onChange={(value) =>
                        set({
                          criteria: form.criteria.map((c, i) =>
                            i === index ? { ...c, note: value } : c,
                          ),
                        })
                      }
                    />
                  </div>
                  {form.toolIds.length === 0 ? (
                    <p className="mt-3 text-body-sm text-muted">
                      اول ابزارهای مقایسه را انتخاب کن تا مقدار هر معیار برای هر
                      ابزار بیاید.
                    </p>
                  ) : (
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      {form.toolIds.map((toolId) => (
                        <TextField
                          key={toolId}
                          id={`criterion-${index}-value-${toolId}`}
                          label={`مقدار برای ${toolName(tools, toolId)} (خالی یعنی نامشخص)`}
                          value={criterion.values[toolId] ?? ""}
                          onChange={(value) =>
                            set({
                              criteria: form.criteria.map((c, i) =>
                                i === index
                                  ? {
                                      ...c,
                                      values: { ...c.values, [toolId]: value },
                                    }
                                  : c,
                              ),
                            })
                          }
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <Button
                size="sm"
                onPress={() =>
                  set({
                    criteria: [
                      ...form.criteria,
                      {
                        key: "",
                        label: "",
                        note: "",
                        sortOrder: String(form.criteria.length),
                        values: {},
                      },
                    ],
                  })
                }
              >
                افزودن معیار
              </Button>
            </div>

            <div className="mt-5 flex gap-2">
              <Button
                type="submit"
                variant="primary"
                isDisabled={busy}
                className="h-11"
              >
                {busy
                  ? "در حال ذخیره..."
                  : editingId
                    ? "ذخیره ویرایش مقایسه"
                    : "ساختن مقایسه"}
              </Button>
              {editingId && (
                <Button
                  className="h-11"
                  onPress={() => {
                    setEditingId(null);
                    setForm(emptyComparisonForm);
                  }}
                >
                  لغو ویرایش
                </Button>
              )}
            </div>
            <Msg message={message} />
          </form>
        </>
      )}
    </>
  );
}
