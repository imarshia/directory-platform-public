import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, Chip } from "@heroui/react";
import {
  FileText,
  Files,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Rocket,
  Repeat,
  Search,
  Star,
  Settings,
  Sun,
  Tags,
  Users,
} from "lucide-react";
import { api, ApiError, type AdminUser, type Overview } from "./lib/api";
import {
  normalizeBackupCode,
  secondFactorErrorMessage,
} from "./lib/mfa-recovery";
import {
  articleFields,
  categoryFields,
  MediaPage,
  PublishHistory,
  RedirectsPage,
  SearchSynonymsPage,
  ResourcePage,
  ReviewsPage,
} from "./cms";
import { AlternativeWizard } from "./alternative-wizard";
import { AlternativesEditor } from "./alternative-editor";
import { PagesPage } from "./pages-page";
import { UsersPage } from "./users-page";
import { MfaSettings } from "./mfa-settings";

type View =
  | "dashboard"
  | "articles"
  | "pages"
  | "alternatives"
  | "categories"
  | "media"
  | "publishing"
  | "reviews"
  | "users"
  | "redirects"
  | "search-synonyms"
  | "settings";

const navItems: { view: View; label: string; icon: typeof LayoutDashboard }[] =
  [
    { view: "dashboard", label: "داشبورد", icon: LayoutDashboard },
    { view: "articles", label: "مقاله‌ها", icon: FileText },
    { view: "pages", label: "همه صفحات", icon: Files },
    { view: "alternatives", label: "جایگزین‌ها", icon: Repeat },
    { view: "categories", label: "دسته‌بندی‌ها", icon: Tags },
    { view: "media", label: "کتابخانه رسانه", icon: Images },
    { view: "publishing", label: "انتشار", icon: Rocket },
    { view: "reviews", label: "دیدگاه‌های مقاله‌ها", icon: Star },
    { view: "users", label: "کاربران", icon: Users },
    { view: "redirects", label: "ریدایرکت‌ها", icon: Rocket },
    { view: "search-synonyms", label: "مترادف‌های جستجو", icon: Search },
    { view: "settings", label: "تنظیمات", icon: Settings },
  ];

function ThemeButton() {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  return (
    <button
      type="button"
      aria-label={dark ? "فعال کردن حالت روشن" : "فعال کردن حالت تیره"}
      className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-2"
      onClick={() => {
        const next = dark ? "light" : "dark";
        setDark(!dark);
        document.documentElement.dataset.theme = next;
        document.documentElement.style.colorScheme = next;
        try {
          localStorage.setItem("directory-theme", next);
        } catch {
          // Ignore storage failures.
        }
      }}
    >
      {dark ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
    </button>
  );
}

function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secondFactor, setSecondFactor] = useState(false);
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (secondFactor) {
        if (useRecovery) await api.verifyBackupCode(normalizeBackupCode(code));
        else await api.verifyTotp(code.trim());
        onSignedIn();
        return;
      }
      const result = await api.signIn(email, password);
      if (result.twoFactorRedirect) setSecondFactor(true);
      else onSignedIn();
    } catch (err) {
      setError(
        secondFactor
          ? secondFactorErrorMessage(
              err instanceof ApiError ? err.status : undefined,
              err instanceof ApiError ? err.code : undefined,
              useRecovery,
            )
          : "ورود انجام نشد. ایمیل و رمز عبور را بررسی کن.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-2 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-border bg-surface p-8"
      >
        <h1 className="text-h1 font-bold">پنل مدیریت دایرکتوری</h1>
        <p className="mt-2 text-body-sm text-muted">
          ثبت‌نام عمومی وجود ندارد. فقط مدیر سایت می‌تواند وارد شود.
        </p>
        {secondFactor ? (
          <div className="mt-6 space-y-4">
            <div>
              <label htmlFor="code" className="text-body-sm font-semibold">
                {useRecovery ? "کد بازیابی" : "کد برنامه احراز هویت"}
              </label>
              <input
                id="code"
                required
                autoComplete="one-time-code"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode={useRecovery ? "text" : "numeric"}
                placeholder={useRecovery ? "XXXXX-XXXXX" : undefined}
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="mt-2 h-12 w-full rounded-lg border border-border bg-field px-4 text-left font-mono"
              />
              {useRecovery && (
                <p className="mt-2 text-body-sm text-muted">
                  قالب کد بازیابی{" "}
                  <span dir="ltr" className="font-mono">XXXXX-XXXXX</span> است
                  و حروف بزرگ و کوچک باید دقیقاً مثل کد ذخیره‌شده باشند. هر
                  کد فقط یک بار کار می‌کند.
                </p>
              )}
            </div>
            <button
              type="button"
              className="text-body-sm font-semibold text-accent-text"
              onClick={() => {
                setUseRecovery(!useRecovery);
                setCode("");
                setError(null);
              }}
            >
              {useRecovery
                ? "استفاده از کد برنامه احراز هویت"
                : "گوشی را نداری؟ از کد بازیابی استفاده کن"}
            </button>
          </div>
        ) : (
        <div className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="text-body-sm font-semibold">
              ایمیل
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="username"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-2 h-12 w-full rounded-lg border border-border bg-field px-4 text-left"
            />
          </div>
          <div>
            <label htmlFor="password" className="text-body-sm font-semibold">
              رمز عبور
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-2 h-12 w-full rounded-lg border border-border bg-field px-4 text-left"
            />
          </div>
        </div>
        )}
        {error && (
          <p
            role="alert"
            className="mt-4 text-body-sm font-semibold text-danger"
          >
            {error}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          isDisabled={busy}
          className="mt-6 h-12 w-full"
        >
          {busy ? "در حال ورود..." : secondFactor ? "تایید کد" : "ورود"}
        </Button>
      </form>
    </main>
  );
}

export default function App() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [view, setView] = useState<View>("dashboard");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [navOpen, setNavOpen] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const { user: me } = await api.me();
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const publishActive =
    overview?.lastPublish?.status === "requested" ||
    overview?.lastPublish?.status === "in_progress";

  // The GitHub workflow reports completion through a server callback, so
  // the panel must re-read the status while a publish is active. Without
  // polling the dashboard kept showing the stale in_progress snapshot
  // forever, even after the callback had marked the run succeeded.
  useEffect(() => {
    if (!user || !publishActive) return;
    const timer = window.setInterval(() => {
      void api
        .overview()
        .then(setOverview)
        .catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [user, publishActive]);

  useEffect(() => {
    if (!user) return;
    // An expired session mid-use returns to the login screen instead of
    // leaving an empty dashboard; other failures surface as a message.
    const onError = (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
      } else {
        setMessage("دریافت اطلاعات از سرور ناموفق بود. صفحه را تازه کن.");
      }
    };
    void api.overview().then(setOverview).catch(onError);
  }, [user]);

  if (checking) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-body-sm text-muted">در حال بررسی ورود...</p>
      </main>
    );
  }

  if (!user) return <Login onSignedIn={() => void loadSession()} />;

  const stats = [
    { label: "مقاله‌ها", value: overview?.articles, icon: FileText },
    { label: "دسته‌بندی‌ها", value: overview?.categories, icon: Tags },
    {
      label: "دیدگاه‌های در انتظار تایید",
      value: overview?.pendingArticleComments,
      icon: Star,
    },
    {
      label: "پرسش‌های ابزارها در انتظار تایید",
      value: overview?.pendingToolQa,
      icon: Star,
    },
  ];

  async function publish() {
    setPublishing(true);
    setMessage(null);
    try {
      const result = await api.publish();
      setMessage(
        result.dispatch === "triggered"
          ? "انتشار درخواست شد. ساخت و استقرار سایت عمومی در گیت‌هاب اکشنز در حال انجام است؛ تا پایان آن، نسخه قبلی سایت آنلاین می‌ماند."
          : "درخواست انتشار ثبت شد، اما اتصال گیت‌هاب هنوز تنظیم نشده است. مراحل را در docs/DEPLOYMENT.md ببین.",
      );
      setOverview(await api.overview());
    } catch {
      setMessage("درخواست انتشار ثبت نشد. دوباره تلاش کن.");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-background">
        <div className="flex h-16 items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="باز و بسته کردن منو"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-2 lg:hidden"
              onClick={() => setNavOpen(!navOpen)}
            >
              <Menu size={20} aria-hidden />
            </button>
            <div>
              <p className="text-h3 font-bold">
                مدیریت دایرکتوری<span className="text-accent-text">.</span>
              </p>
              <p className="text-caption text-muted">
                پنل مدیریت / {navItems.find((i) => i.view === view)?.label}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span
              className="hidden text-body-sm text-muted md:inline"
              dir="ltr"
            >
              {user.email}
            </span>
            <ThemeButton />
            <button
              type="button"
              aria-label="خروج"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-2"
              onClick={() => {
                void api.signOut().finally(() => setUser(null));
              }}
            >
              <LogOut size={20} aria-hidden />
            </button>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 md:px-6 lg:grid-cols-[256px_minmax(0,1fr)]">
        {navOpen && (
          <button
            type="button"
            aria-label="بستن منو"
            className="fixed inset-0 z-40 bg-black/50 lg:hidden"
            onClick={() => setNavOpen(false)}
          />
        )}
        <nav
          aria-label="بخش‌های پنل"
          className={`${
            navOpen ? "flex" : "hidden"
          } fixed inset-y-0 right-0 z-50 w-72 flex-col gap-1 overflow-y-auto border-l border-border bg-background p-4 lg:sticky lg:top-24 lg:z-auto lg:flex lg:max-h-[calc(100vh-7rem)] lg:w-auto lg:self-start lg:border-0 lg:bg-transparent lg:p-0`}
        >
          {navItems.map((item) => (
            <button
              key={item.view}
              type="button"
              onClick={() => {
                setView(item.view);
                setNavOpen(false);
              }}
              aria-current={view === item.view ? "page" : undefined}
              className={`flex h-11 items-center gap-3 rounded-lg px-4 text-body-sm font-semibold ${
                view === item.view
                  ? "bg-accent-soft text-accent-text"
                  : "hover:bg-surface-2"
              }`}
            >
              <item.icon size={20} aria-hidden /> {item.label}
            </button>
          ))}
        </nav>

        <main className="min-w-0">
          {view === "dashboard" || view === "publishing" ? (
            <>
              <h1 className="text-h1 font-bold">
                {view === "publishing" ? "انتشار" : "داشبورد"}
              </h1>
              <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                {stats.map((stat) => (
                  <section
                    key={stat.label}
                    className="rounded-xl border border-border bg-surface p-5"
                  >
                    <stat.icon
                      size={24}
                      aria-hidden
                      className="text-accent-text"
                    />
                    <p className="mt-3 text-h2 font-bold" dir="ltr">
                      {stat.value ?? "—"}
                    </p>
                    <p className="text-body-sm text-muted">{stat.label}</p>
                  </section>
                ))}
              </div>

              <section className="mt-6 rounded-xl border border-border bg-surface p-6">
                <h2 className="text-h3 font-semibold">انتشار سایت عمومی</h2>
                <p className="mt-2 text-body-sm text-muted">
                  ذخیره در دیتابیس یعنی محتوا آماده است، نه اینکه روی سایت عمومی
                  دیده شود. با دکمه انتشار، سایت استاتیک دوباره ساخته و مستقر
                  می‌شود.
                </p>
                {overview?.lastPublish && (
                  <p className="mt-3 text-body-sm">
                    آخرین انتشار:{" "}
                    <Chip size="sm" variant="soft">
                      {{
                        requested: "در صف",
                        in_progress: "در حال انتشار",
                        succeeded: "موفق",
                        failed: "ناموفق",
                      }[overview.lastPublish.status] ??
                        overview.lastPublish.status}
                    </Chip>{" "}
                    <span dir="ltr">{overview.lastPublish.requestedAt}</span>
                  </p>
                )}
                <Button
                  variant="primary"
                  isDisabled={publishing || publishActive}
                  onPress={() => void publish()}
                  className="mt-5 h-11"
                >
                  {publishing
                    ? "در حال ثبت درخواست..."
                    : publishActive
                      ? "انتشار در حال انجام است..."
                      : "انتشار سایت عمومی"}
                </Button>
                {message && (
                  <p role="status" className="mt-4 text-body-sm">
                    {message}
                  </p>
                )}
              </section>
              <PublishHistory
                refreshKey={`${overview?.lastPublish?.id ?? ""}:${overview?.lastPublish?.status ?? ""}`}
              />
            </>
          ) : view === "categories" ? (
            <ResourcePage
              resource="categories"
              title="دسته‌بندی‌ها"
              fields={categoryFields}
              nameKey="name"
              defaults={{
                status: "published",
                sortOrder: "0",
                listingType: "",
                noindex: false,
              }}
            />
          ) : view === "articles" ? (
            <ResourcePage
              resource="articles"
              title="مقاله‌ها"
              fields={articleFields}
              nameKey="title"
              defaults={{
                status: "draft",
                bodyFormat: "markdown",
                sourceType: "research",
                noindex: false,
              }}
            />
          ) : view === "pages" ? (
            <PagesPage />
          ) : view === "alternatives" ? (
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
              <AlternativesEditor />
              <AlternativeWizard />
            </div>
          ) : view === "media" ? (
            <MediaPage />
          ) : view === "redirects" ? (
            <RedirectsPage />
          ) : view === "search-synonyms" ? (
            <SearchSynonymsPage />
          ) : view === "reviews" ? (
            <ReviewsPage />
          ) : view === "users" ? (
            <UsersPage />
          ) : (
            <>
              <h1 className="text-h1 font-bold">تنظیمات</h1>
              <MfaSettings
                enabled={Boolean(user.twoFactorEnabled)}
                onChanged={() => void loadSession()}
              />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
