import { useEffect, useRef, useState, type FormEvent } from "react";

/**
 * Q&A submission form for tool/alternatives pages. The approved thread
 * is rendered statically by ToolQaSection.astro (SEO); this island only
 * handles sign-in state, captcha and posting. Reply buttons in the
 * static thread dispatch a `tool-qa-reply` window event with
 * { parentId, parentName } and this form picks it up.
 */
interface User { name: string; email?: string; image?: string | null }
interface OwnItem { id: string; parentId: string | null; body: string; status: string; pageType: string }

export default function ToolQaForm({
  listingId,
  pageType,
  apiBaseUrl,
}: {
  listingId: string;
  pageType: "tool" | "alternatives";
  apiBaseUrl?: string | undefined;
}) {
  const base = apiBaseUrl?.replace(/\/$/, "");
  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);
  const [own, setOwn] = useState<OwnItem[]>([]);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [website, setWebsite] = useState("");
  const [parent, setParent] = useState<{ id: string; name: string } | null>(null);
  const [captcha, setCaptcha] = useState<{ question: string; token: string } | null>(null);
  const [answer, setAnswer] = useState("");
  const [modal, setModal] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captchaError, setCaptchaError] = useState(false);
  const [loginMessage, setLoginMessage] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function loadCaptcha() {
    if (!base) { setCaptchaError(true); return; }
    setCaptchaError(false);
    try {
      const r = await fetch(`${base}/api/public/captcha`, { credentials: "include" });
      if (!r.ok) throw new Error("captcha failed");
      setCaptcha(await r.json());
    } catch { setCaptcha(null); setCaptchaError(true); }
  }

  useEffect(() => {
    if (!base) { setChecked(true); return; }
    fetch(`${base}/api/public/tools/${listingId}/qa/me`, { credentials: "include" })
      .then(async (r) => {
        if (r.ok) {
          const d = await r.json() as { user: User; items: OwnItem[] };
          setUser(d.user); setName(d.user.name ?? "");
          setOwn(d.items.filter((i) => i.pageType === pageType));
        }
      }).catch(() => undefined).finally(() => setChecked(true));
    void loadCaptcha();
  }, [base, listingId, pageType]);

  useEffect(() => {
    const onReply = (event: Event) => {
      const detail = (event as CustomEvent<{ parentId: string; parentName: string }>).detail;
      if (!detail?.parentId) return;
      setParent({ id: detail.parentId, name: detail.parentName ?? "" });
      setMessage(null);
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      formRef.current?.querySelector("textarea")?.focus();
    };
    window.addEventListener("tool-qa-reply", onReply);
    return () => window.removeEventListener("tool-qa-reply", onReply);
  }, []);

  async function signIn() {
    if (!base) { setLoginMessage("ورود با گوگل فعلا در دسترس نیست."); return; }
    setBusy(true); setLoginMessage(null);
    try {
      const r = await fetch(`${base}/api/auth/sign-in/social`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "google", callbackURL: window.location.href }) });
      const d = await r.json().catch(() => null) as { url?: string } | null;
      if (r.ok && d?.url) window.location.href = d.url;
      else setLoginMessage("ورود با گوگل انجام نشد. دوباره تلاش کن.");
    } catch { setLoginMessage("ورود با گوگل انجام نشد. دوباره تلاش کن."); } finally { setBusy(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (checked && !user) { setModal(true); return; }
    if (!base || !captcha) { setMessage("ثبت پرسش فعلا فعال نیست."); return; }
    setBusy(true); setMessage(null);
    try {
      const r = await fetch(`${base}/api/public/tools/${listingId}/qa`, {
        method: "POST", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: name, body, pageType,
          parentId: parent?.id ?? null, website,
          captchaToken: captcha.token, captchaAnswer: answer,
        }),
      });
      if (r.status === 401) { setModal(true); return; }
      if (!r.ok) throw new Error("failed");
      const d = await r.json().catch(() => null) as { item?: OwnItem } | null;
      if (d?.item) setOwn((prev) => [d.item as OwnItem, ...prev]);
      setBody(""); setParent(null); setAnswer("");
      setMessage("پیامت ثبت شد و بعد از تایید نمایش داده می‌شود.");
      void loadCaptcha();
    } catch { setMessage("ثبت پیام انجام نشد. پاسخ کپچا رو چک کن و دوباره تلاش کن."); void loadCaptcha(); }
    finally { setBusy(false); }
  }

  if (!checked) {
    return (
      <div className="skeleton-card" aria-hidden="true">
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <div className="skeleton skeleton-avatar" />
          <div className="skeleton skeleton-line title" />
        </div>
        <div className="skeleton skeleton-line" />
        <div className="skeleton skeleton-line short" />
      </div>
    );
  }
  const pendingOwn = own.filter((i) => i.status === "pending");
  return (
    <div className="tool-qa-form-wrap">
      <form ref={formRef} onSubmit={submit} className="blog-comment-form">
        {parent && (
          <p className="tool-qa-replying">
            در پاسخ به {parent.name}
            <button type="button" onClick={() => setParent(null)}>لغو پاسخ</button>
          </p>
        )}
        <label className="blog-field">
          <span>نام کامل</span>
          <input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="نام کامل تو" />
        </label>
        <label className="blog-field">
          <span>{parent ? "پاسخ تو" : "پرسش تو"}</span>
          <textarea required minLength={3} maxLength={2000} rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder={parent ? "پاسخت رو اینجا بنویس..." : "سوالت رو اینجا بپرس..."} />
        </label>
        {/* Honeypot: hidden from humans, bots fill it. */}
        <label className="tool-qa-honeypot" aria-hidden="true">
          وب‌سایت
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </label>
        <div className="blog-comment-row blog-captcha-row">
          <label className="blog-field">
            <span>کپچا: {captcha ? captcha.question : captchaError ? "بارگذاری نشد" : "در حال بارگذاری..."}</span>
            <input required inputMode="numeric" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="پاسخ" aria-label="پاسخ کپچا" />
          </label>
          {captchaError && <button type="button" onClick={() => void loadCaptcha()} className="blog-submit">تلاش دوباره</button>}
          <button type="submit" disabled={busy} className="blog-submit">{parent ? "ارسال پاسخ" : "ارسال پرسش"}</button>
        </div>
        {user && <p className="blog-form-note">با حساب گوگل وارد شده‌ای{user.email ? ` (${user.email})` : ""}. ایمیلت نمایش داده نمی‌شود.</p>}
        {pendingOwn.length > 0 && <p className="blog-form-note">{pendingOwn.length.toLocaleString("fa-IR")} پیام تو در انتظار تایید است.</p>}
        {message && <p role="status" className="blog-form-note">{message}</p>}
      </form>
      {modal && (
        <div className="blog-modal-backdrop" role="presentation" onClick={() => setModal(false)}>
          <div className="blog-modal" role="dialog" aria-modal="true" aria-labelledby="tool-qa-login-title" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="blog-modal-close" aria-label="بستن" onClick={() => setModal(false)}>×</button>
            <h3 id="tool-qa-login-title">برای پرسش و پاسخ وارد شو</h3>
            <p>با حساب گوگل وارد شو تا پرسشت با نام و عکس پروفایلت ثبت بشه. ایمیلت فقط برای ارتباط نگه داشته می‌شود و نمایش داده نمی‌شود.</p>
            <button type="button" disabled={busy} onClick={() => void signIn()} className="blog-submit blog-google">{busy ? "در حال انتقال به گوگل..." : "ورود با گوگل"}</button>
            {loginMessage && <p role="alert" className="blog-form-note">{loginMessage}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
