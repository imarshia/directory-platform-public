// Recovery codes are case-sensitive XXXXX-XXXXX. Normalize only spacing
// and a missing dash; never change letter case.
export function normalizeBackupCode(input: string): string {
  const compact = input.replace(/\s+/g, "");
  if (/^[A-Za-z0-9]{10}$/.test(compact)) {
    return `${compact.slice(0, 5)}-${compact.slice(5)}`;
  }
  return compact;
}

export function secondFactorErrorMessage(
  status: number | undefined,
  code: string | undefined,
  useRecovery: boolean,
): string {
  switch (code) {
    case "INVALID_BACKUP_CODE":
      return "کد بازیابی درست نیست. قالب کد XXXXX-XXXXX است و حروف بزرگ و کوچک باید دقیقاً مثل کد ذخیره‌شده باشند.";
    case "INVALID_CODE":
      return "کد برنامه احراز هویت درست نیست. کد تازه برنامه را وارد کن.";
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return "تلاش‌های ناموفق زیاد شده است. کمی صبر کن و دوباره از اول وارد شو.";
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return "حساب به‌خاطر تلاش‌های ناموفق موقتاً قفل شده است. بعداً دوباره تلاش کن.";
    case "INVALID_TWO_FACTOR_COOKIE":
      return "مهلت این مرحله ورود تمام شده است. صفحه را تازه کن و از اول وارد شو.";
    case "TWO_FACTOR_NOT_ENABLED":
    case "BACKUP_CODES_NOT_ENABLED":
      return "این روش ورود برای حساب فعال نیست.";
    default:
      if (status === 429) {
        return "درخواست‌ها زیاد شده است. کمی صبر کن و دوباره تلاش کن.";
      }
      return useRecovery
        ? "کد بازیابی پذیرفته نشد. قالب XXXXX-XXXXX و بزرگی و کوچکی حروف را بررسی کن."
        : "کد برنامه احراز هویت پذیرفته نشد. کد تازه را وارد کن.";
  }
}
