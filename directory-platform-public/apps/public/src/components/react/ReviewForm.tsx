import { useEffect, useState, type FormEvent } from "react";

interface OwnReview {
  rating: number;
  body: string;
  status: "pending" | "approved" | "rejected";
}

/**
 * Interactive island for Google sign-in and review submission. Approved
 * reviews themselves are static HTML from the snapshot; this only talks
 * to the API for the signed-in user's own review. Without a configured
 * API base URL it renders a quiet unavailable note.
 */
export default function ReviewForm({
  listingId,
  apiBaseUrl,
}: {
  listingId: string;
  apiBaseUrl?: string | undefined;
}) {
  const [userName, setUserName] = useState<string | null>(null);
  const [own, setOwn] = useState<OwnReview | null>(null);
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = apiBaseUrl?.replace(/\/$/, "");

  useEffect(() => {
    if (!base) return;
    fetch(`${base}/api/public/listings/${listingId}/reviews/me`, {
      credentials: "include",
    })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as {
          user: { name: string };
          item: OwnReview | null;
        };
        setUserName(data.user.name);
        if (data.item) {
          setOwn(data.item);
          setRating(data.item.rating);
          setBody(data.item.body);
        }
      })
      .catch(() => undefined);
  }, [base, listingId]);

  if (!base) {
    return (
      <p className="mt-4 text-body-sm text-muted">ثبت نظر فعلا فعال نیست.</p>
    );
  }

  async function signIn() {
    setBusy(true);
    try {
      const response = await fetch(`${base}/api/auth/sign-in/social`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: "google",
          callbackURL: window.location.href,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        url?: string;
      } | null;
      if (data?.url) window.location.href = data.url;
      else setMessage("ورود با گوگل فعلا در دسترس نیست.");
    } catch {
      setMessage("ورود با گوگل فعلا در دسترس نیست.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(
        `${base}/api/public/listings/${listingId}/reviews`,
        {
          method: own ? "PUT" : "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rating, body }),
        },
      );
      if (!response.ok) throw new Error("failed");
      setOwn({ rating, body, status: "pending" });
      setMessage("نظرت ثبت شد و بعد از تایید نمایش داده می‌شود.");
    } catch {
      setMessage("ثبت نظر انجام نشد. دوباره تلاش کن.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const response = await fetch(
        `${base}/api/public/listings/${listingId}/reviews`,
        { method: "DELETE", credentials: "include" },
      );
      if (!response.ok) throw new Error("failed");
      setOwn(null);
      setBody("");
      setMessage("نظرت حذف شد.");
    } catch {
      setMessage("حذف نظر انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  if (!userName) {
    return (
      <div className="mt-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => void signIn()}
          className="btn btn-primary px-5 disabled:opacity-60"
        >
          ورود با گوگل و ثبت نظر
        </button>
        {message && (
          <p role="status" className="mt-3 text-body-sm">
            {message}
          </p>
        )}
      </div>
    );
  }

  const statusLabel =
    own?.status === "approved"
      ? "منتشرشده"
      : own?.status === "rejected"
        ? "ردشده"
        : "در انتظار تایید";

  return (
    <form onSubmit={submit} className="mt-4 space-y-4">
      <p className="text-body-sm text-muted">
        وارد شده‌ای، {userName}.{own && <> وضعیت نظر فعلی تو: {statusLabel}.</>}
      </p>
      <div
        role="radiogroup"
        aria-label="امتیاز"
        className="flex gap-1"
        dir="ltr"
      >
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value} ستاره`}
            onClick={() => setRating(value)}
            className={`text-h2 leading-none ${value <= rating ? "text-accent-text" : "text-muted"}`}
          >
            ★
          </button>
        ))}
      </div>
      <div>
        <label htmlFor="review-body" className="text-body-sm font-semibold">
          نظر تو
        </label>
        <textarea
          id="review-body"
          required
          minLength={3}
          maxLength={2000}
          rows={4}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          className="mt-2 w-full rounded-lg border border-border bg-field px-4 py-3"
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={busy}
          className="btn btn-primary px-5 disabled:opacity-60"
        >
          {own ? "ویرایش نظر" : "ثبت نظر"}
        </button>
        {own && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="btn btn-ghost px-5 disabled:opacity-60"
          >
            حذف نظر
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="text-body-sm">
          {message}
        </p>
      )}
    </form>
  );
}
