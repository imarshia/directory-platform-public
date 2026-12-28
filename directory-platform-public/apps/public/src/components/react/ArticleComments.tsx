import { useEffect, useState, type FormEvent } from "react";

interface Own { displayName: string; rating: number; body: string; status: string }
interface User { name: string; email?: string; image?: string | null }

export default function ArticleComments({ articleId, apiBaseUrl }: { articleId: string; apiBaseUrl?: string | undefined }) {
  const base = apiBaseUrl?.replace(/\/$/, "");
  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);
  const [own, setOwn] = useState<Own | null>(null);
  const [name, setName] = useState("");
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [captcha, setCaptcha] = useState<{ question: string; token: string } | null>(null);
  const [answer, setAnswer] = useState("");
  const [modal, setModal] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captchaError, setCaptchaError] = useState(false);
  const [loginMessage, setLoginMessage] = useState<string | null>(null);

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
    fetch(`${base}/api/public/articles/${articleId}/comments/me`, { credentials: "include" })
      .then(async (r) => {
        if (r.ok) {
          const d = await r.json() as { user: User; item: Own | null };
          setUser(d.user); setName(d.item?.displayName ?? d.user.name ?? "");
          if (d.item) { setOwn(d.item); setRating(d.item.rating); setBody(d.item.body); }
        }
      }).catch(() => undefined).finally(() => setChecked(true));
    void loadCaptcha();
  }, [base, articleId]);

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
    if (!rating) { setMessage("اول امتیازت رو با ستاره‌ها مشخص کن."); return; }
    if (checked && !user) { setModal(true); return; }
    if (!base || !captcha) { setMessage("ثبت نظر فعلا فعال نیست."); return; }
    setBusy(true); setMessage(null);
    try {
      const r = await fetch(`${base}/api/public/articles/${articleId}/comments`, {
        method: own ? "PUT" : "POST", credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: name, rating, body, captchaToken: captcha.token, captchaAnswer: answer }),
      });
      if (r.status === 401) { setModal(true); return; }
      if (!r.ok) throw new Error("failed");
      setOwn({ displayName: name, rating, body, status: "pending" });
      setMessage("نظرت ثبت شد و بعد از تایید و انتشار نمایش داده می‌شود.");
      setAnswer(""); void loadCaptcha();
    } catch { setMessage("ثبت نظر انجام نشد. پاسخ کپچا رو چک کن و دوباره تلاش کن."); void loadCaptcha(); }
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
  return (
    <div className="blog-comment-form-wrap">
      <form onSubmit={submit} className="blog-comment-form">
        <div className="blog-comment-row">
          <label className="blog-field">
            <span>نام کامل</span>
            <input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="نام کامل تو" />
          </label>
          <div className="blog-field">
            <span>امتیاز تو</span>
            <div role="radiogroup" aria-label="امتیاز" className="blog-stars-input" dir="ltr">
              {[1,2,3,4,5].map((v) => (
                <button key={v} type="button" role="radio" aria-checked={rating===v} aria-label={`${v} ستاره`} onClick={() => setRating(v)} className={v<=rating?"on":""}>★</button>
              ))}
            </div>
          </div>
        </div>
        <label className="blog-field">
          <span>نظر یا پرسش تو</span>
          <textarea required minLength={3} maxLength={2000} rows={4} value={body} onChange={(e)=>setBody(e.target.value)} placeholder="نظرت رو اینجا بنویس..." />
        </label>
        <div className="blog-comment-row blog-captcha-row">
          <label className="blog-field">
            <span>کپچا: {captcha ? captcha.question : captchaError ? "بارگذاری نشد" : "در حال بارگذاری..."}</span>
            <input required inputMode="numeric" value={answer} onChange={(e)=>setAnswer(e.target.value)} placeholder="پاسخ" aria-label="پاسخ کپچا" />
          </label>
          {captchaError && <button type="button" onClick={() => void loadCaptcha()} className="blog-submit">تلاش دوباره</button>}
          <button type="submit" disabled={busy} className="blog-submit">{own ? "ویرایش نظر" : "ارسال نظر"}</button>
        </div>
        {user && <p className="blog-form-note">با حساب گوگل وارد شده‌ای{user.email ? ` (${user.email})` : ""}. ایمیلت نمایش داده نمی‌شود.</p>}
        {own && <p className="blog-form-note">وضعیت نظر تو: {own.status==="approved"?"منتشرشده":own.status==="rejected"?"ردشده":"در انتظار تایید"}.</p>}
        {message && <p role="status" className="blog-form-note">{message}</p>}
      </form>
      {modal && (
        <div className="blog-modal-backdrop" role="presentation" onClick={() => setModal(false)}>
          <div className="blog-modal" role="dialog" aria-modal="true" aria-labelledby="blog-login-title" onClick={(e)=>e.stopPropagation()}>
            <button type="button" className="blog-modal-close" aria-label="بستن" onClick={()=>setModal(false)}>×</button>
            <h3 id="blog-login-title">برای ثبت نظر وارد شو</h3>
            <p>با حساب گوگل وارد شو تا نظرت با نام و عکس پروفایلت ثبت بشه. ایمیلت فقط برای ارتباط نگه داشته می‌شود و نمایش داده نمی‌شود.</p>
            <button type="button" disabled={busy} onClick={()=>void signIn()} className="blog-submit blog-google">{busy ? "در حال انتقال به گوگل..." : "ورود با گوگل"}</button>
            {loginMessage && <p role="alert" className="blog-form-note">{loginMessage}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
