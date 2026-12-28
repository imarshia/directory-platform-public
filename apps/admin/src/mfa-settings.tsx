import { useState, type FormEvent } from "react";
import { Button } from "@heroui/react";
import { api } from "./lib/api";

// Opt-in TOTP enrollment for the admin. No forced gate yet: enrollment,
// recovery-code saving and a re-login test come before any enforcement.
export function MfaSettings({
  enabled,
  onChanged,
}: {
  enabled: boolean;
  onChanged: () => void;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError("انجام نشد. رمز عبور و کد را بررسی کن و دوباره تلاش کن.");
    } finally {
      setBusy(false);
    }
  }

  const startEnroll = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const result = await api.enableTwoFactor(password);
      const uri = new URL(result.totpURI);
      setSecret(uri.searchParams.get("secret"));
      setBackupCodes(result.backupCodes);
    });
  };

  const verifyEnroll = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.verifyTotp(code.trim());
      setSecret(null);
      setCode("");
      onChanged();
    });
  };

  const regenerate = () => {
    void run(async () => {
      const result = await api.generateBackupCodes(password);
      setBackupCodes(result.backupCodes);
      setSaved(false);
      setPassword("");
    });
  };

  const disable = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      // Require a live authenticator code as well as the password.
      await api.verifyTotp(code.trim());
      await api.disableTwoFactor(password);
      setPassword("");
      setCode("");
      onChanged();
    });
  };

  const inputClass =
    "mt-2 h-12 w-full rounded-lg border border-border bg-field px-4 text-left";

  return (
    <section className="mt-6 rounded-xl border border-border bg-surface p-6">
      <h2 className="text-h3 font-semibold">ورود دو مرحله‌ای (TOTP)</h2>
      <p className="mt-2 text-body-sm text-muted">
        {enabled
          ? "فعال است. هنگام ورود، بعد از رمز عبور کد برنامه احراز هویت یا یک کد بازیابی لازم است."
          : "هنوز فعال نیست. فعال‌سازی اختیاری است و تا وقتی ورود مجدد و کد بازیابی را تست نکرده‌ای، اجباری نمی‌شود."}
      </p>

      {!enabled && !secret && (
        <form onSubmit={startEnroll} className="mt-4 max-w-md">
          <label className="text-body-sm font-semibold" htmlFor="mfa-password">
            رمز عبور فعلی
          </label>
          <input
            id="mfa-password"
            type="password"
            required
            dir="ltr"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          <Button type="submit" variant="primary" isDisabled={busy} className="mt-4 h-11">
            شروع فعال‌سازی
          </Button>
        </form>
      )}

      {secret && (
        <div className="mt-4 max-w-xl space-y-4">
          <div>
            <p className="text-body-sm font-semibold">
              این کلید را در برنامه احراز هویت (Google Authenticator یا مشابه) با
              گزینه ورود دستی اضافه کن:
            </p>
            <p dir="ltr" className="mt-2 break-all rounded-lg bg-surface-2 p-3 font-mono text-body-sm">
              {secret}
            </p>
          </div>
          <div>
            <p className="text-body-sm font-semibold">کدهای بازیابی (فقط همین یک بار نمایش داده می‌شوند)</p>
            <ul dir="ltr" className="mt-2 grid grid-cols-2 gap-2 font-mono text-body-sm">
              {backupCodes.map((c) => (
                <li key={c} className="rounded-lg bg-surface-2 p-2 text-center">{c}</li>
              ))}
            </ul>
            <p className="mt-2 text-body-sm font-semibold text-danger">
              کدها را آفلاین و جای امن نگه دار؛ هر کد فقط یک بار کار می‌کند و اگر
              گوشی و کدها را با هم از دست بدهی، راه ورود نمی‌ماند.
            </p>
            <label className="mt-3 flex items-center gap-2 text-body-sm">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
              کدهای بازیابی را آفلاین ذخیره کردم
            </label>
          </div>
          <form onSubmit={verifyEnroll}>
            <label className="text-body-sm font-semibold" htmlFor="mfa-code">
              کد 6 رقمی برنامه احراز هویت
            </label>
            <input
              id="mfa-code"
              required
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={inputClass}
            />
            <Button type="submit" variant="primary" isDisabled={busy || !saved} className="mt-4 h-11">
              تایید و فعال‌سازی
            </Button>
          </form>
        </div>
      )}

      {enabled && (
        <form onSubmit={disable} className="mt-4 max-w-md space-y-4">
          <div>
            <label className="text-body-sm font-semibold" htmlFor="mfa-disable-password">
              رمز عبور فعلی
            </label>
            <input
              id="mfa-disable-password"
              type="password"
              required
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-body-sm font-semibold" htmlFor="mfa-disable-code">
              کد برنامه احراز هویت
            </label>
            <input
              id="mfa-disable-code"
              required
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="primary"
              isDisabled={busy || !password}
              className="h-11"
              onPress={regenerate}
            >
              تولید کدهای بازیابی جدید
            </Button>
            <Button type="submit" variant="danger" isDisabled={busy} className="h-11">
              غیرفعال کردن ورود دو مرحله‌ای
            </Button>
          </div>
          <p className="text-body-sm text-muted">
            تولید کد جدید به رمز عبور فعلی نیاز دارد و همه کدهای قبلی را باطل
            می‌کند. کدهای تازه فقط یک بار نمایش داده می‌شوند.
          </p>
        </form>
      )}

      {enabled && backupCodes.length > 0 && (
        <div className="mt-4 max-w-xl">
          <p className="text-body-sm font-semibold">
            کدهای بازیابی جدید (فقط همین یک بار نمایش داده می‌شوند)
          </p>
          <ul dir="ltr" className="mt-2 grid grid-cols-2 gap-2 font-mono text-body-sm">
            {backupCodes.map((c) => (
              <li key={c} className="rounded-lg bg-surface-2 p-2 text-center">{c}</li>
            ))}
          </ul>
          <p className="mt-2 text-body-sm font-semibold text-danger">
            کدهای قبلی باطل شده‌اند. این مجموعه را آفلاین و جای امن نگه دار؛
            قالب هر کد XXXXX-XXXXX است و حروف بزرگ و کوچک آن مهم‌اند.
          </p>
          <label className="mt-3 flex items-center gap-2 text-body-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
            کدهای بازیابی جدید را آفلاین ذخیره کردم
          </label>
          <Button
            type="button"
            variant="primary"
            isDisabled={!saved}
            className="mt-3 h-11"
            onPress={() => setBackupCodes([])}
          >
            ذخیره کردم، بستن
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-body-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
