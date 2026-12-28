import type { ToolProfileInput } from "./lib/api";

export interface ToolSeed {
  name: string;
  slug: string;
  summary: string;
  description: string;
  websiteUrl: string;
  logo: string;
  kind: "ir" | "oss";
  pricingModel: ToolProfileInput["pricingModel"];
  pricingLabel?: string;
  trial?: string;
  license?: string;
  repositoryUrl?: string;
  githubStars?: string;
  lastUpdate?: string;
  persianSupport: boolean | null;
  originCountry: string | null;
  famous: { name: string; slug: string; websiteUrl: string; logo: string };
  reason: string;
}

/** First real batch, verified 2026-12-25 from official sites and GitHub. */
export const alternativeSeeds: ToolSeed[] = [
  {
    name: "AppFlowy", slug: "appflowy", kind: "oss",
    summary: "یادداشت و مدیریت کار تیمی، با داده‌هایی که دست خودت می‌مونه",
    description: "اگه از نوشن استفاده می‌کنی ولی دوست داری داده‌هات روی سرور خودت باشه، AppFlowy همون حس آشنای صفحه و جدول رو می‌ده. متن‌بازه و می‌تونی خودت میزبانی‌اش کنی.",
    websiteUrl: "https://appflowy.com", logo: "appflowy.png",
    pricingModel: "freemium", license: "AGPL-3.0",
    repositoryUrl: "https://github.com/AppFlowy-IO/AppFlowy",
    githubStars: "80900", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Notion", slug: "notion", websiteUrl: "https://www.notion.so", logo: "notion.png" },
    reason: "همان فضای کاری نوشن، با مالکیت داده و میزبانی شخصی",
  },
  {
    name: "Mattermost", slug: "mattermost", kind: "oss",
    summary: "چت تیمی و کانال‌های کاری، روی سرور خودت",
    description: "برای تیمی که اسلک رو دوست داره ولی نمی‌خواد پیام‌هاش روی سرور یه شرکت دیگه باشه. کانال، پیام مستقیم و یکپارچه‌سازی داره و روی سرور خودت نصب می‌شه.",
    websiteUrl: "https://mattermost.com", logo: "mattermost.png",
    pricingModel: "freemium", license: "MIT و Apache-2.0",
    repositoryUrl: "https://github.com/mattermost/mattermost",
    githubStars: "39947", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Slack", slug: "slack", websiteUrl: "https://slack.com", logo: "slack.png" },
    reason: "چت تیمی مثل اسلک، با کنترل کامل روی داده‌ها",
  },
  {
    name: "Matomo", slug: "matomo", kind: "oss",
    summary: "آمار بازدید سایت، بدون فرستادن داده کاربر به گوگل",
    description: "همون گزارش‌هایی که از آنالیتیکس می‌گیری رو اینجا هم داری، با این فرق که داده بازدیدکننده‌هات دست خودته. روی هاست خودت نصب می‌شه و نسخه ابری هم داره.",
    websiteUrl: "https://matomo.org", logo: "matomo.png",
    pricingModel: "freemium", license: "GPL-3.0",
    repositoryUrl: "https://github.com/matomo-org/matomo",
    githubStars: "22124", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Google Analytics", slug: "google-analytics", websiteUrl: "https://analytics.google.com", logo: "google-analytics.png" },
    reason: "آمار سایت با مالکیت کامل داده، بدون وابستگی به گوگل",
  },
  {
    name: "Plane", slug: "plane", kind: "oss",
    summary: "مدیریت پروژه و تسک تیمی، ساده‌تر و سبک‌تر از جیرا",
    description: "اگه جیرا برات سنگین و شلوغه، Plane کار اصلی رو ساده انجام می‌ده: ایشو، اسپرینت و نمای کانبان. متن‌بازه و می‌تونی روی سرور خودت بیاریش بالا.",
    websiteUrl: "https://plane.so", logo: "plane.png",
    pricingModel: "freemium", license: "AGPL-3.0",
    repositoryUrl: "https://github.com/makeplane/plane",
    githubStars: "64686", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Jira", slug: "jira", websiteUrl: "https://www.atlassian.com/software/jira", logo: "jira.png" },
    reason: "مدیریت پروژه تیمی بدون شلوغی و هزینه جیرا",
  },
  {
    name: "Penpot", slug: "penpot", kind: "oss",
    summary: "طراحی رابط کاربری توی مرورگر، متن‌باز و رایگان",
    description: "برای طراحی و پروتوتایپ، بدون اینکه به اشتراک فیگما وابسته باشی. توی مرورگر کار می‌کنه، فایل‌ها دست خودته و می‌تونی روی سرور خودت هم نصبش کنی.",
    websiteUrl: "https://penpot.app", logo: "penpot.png",
    pricingModel: "free", license: "MPL-2.0",
    repositoryUrl: "https://github.com/penpot/penpot",
    githubStars: "63763", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Figma", slug: "figma", websiteUrl: "https://www.figma.com", logo: "figma.png" },
    reason: "طراحی رابط کاربری متن‌باز، بدون اشتراک اجباری",
  },
  {
    name: "Nextcloud", slug: "nextcloud", kind: "oss",
    summary: "فایل، تقویم و سند تیمی، روی سرور خودت",
    description: "جای درایو رو برای تیم‌ت می‌گیره: فایل مشترک، سند و تقویم، همه روی سروری که خودت انتخاب می‌کنی. برای وقتی که نمی‌خوای فایل‌های شرکتت دست یه سرویس خارجی باشه.",
    websiteUrl: "https://nextcloud.com", logo: "nextcloud.png",
    pricingModel: "freemium", license: "AGPL-3.0",
    repositoryUrl: "https://github.com/nextcloud/server",
    githubStars: "38031", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Google Drive", slug: "google-drive", websiteUrl: "https://drive.google.com", logo: "google-drive.png" },
    reason: "فضای فایل تیمی با کنترل کامل روی سرور و داده",
  },
  {
    name: "Jitsi Meet", slug: "jitsi-meet", kind: "oss",
    summary: "جلسه ویدیویی توی مرورگر، بدون حساب و بدون نصب",
    description: "یه لینک می‌سازی و جلسه شروع می‌شه، همین. برای جلسه‌های سریع تیمی خوبه و اگه خواستی می‌تونی روی سرور خودت هم اجراش کنی تا همه‌چیز دست خودت باشه.",
    websiteUrl: "https://jitsi.org/meet", logo: "jitsi-meet.png",
    pricingModel: "free", license: "Apache-2.0",
    repositoryUrl: "https://github.com/jitsi/jitsi-meet",
    githubStars: "30508", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Zoom", slug: "zoom", websiteUrl: "https://zoom.us", logo: "zoom.png" },
    reason: "جلسه ویدیویی فوری و رایگان، بدون محدودیت حساب",
  },
  {
    name: "Vikunja", slug: "vikunja", kind: "oss",
    summary: "برد کانبان و لیست کارها، سبک و روی سرور خودت",
    description: "اگه ترلو رو برای نظم دادن به کارها دوست داری، Vikunja همون برد و کارت رو می‌ده ولی متن‌بازه و روی سرور خودت می‌چرخه. برای تیم کوچیک و کار شخصی هر دو خوبه.",
    websiteUrl: "https://vikunja.io", logo: "vikunja.png",
    pricingModel: "freemium", license: "AGPL-3.0",
    repositoryUrl: "https://github.com/go-vikunja/vikunja",
    githubStars: "6480", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Trello", slug: "trello", websiteUrl: "https://trello.com", logo: "trello.png" },
    reason: "کانبان ساده مثل ترلو، بدون وابستگی به سرویس خارجی",
  },
  {
    name: "listmonk", slug: "listmonk", kind: "oss",
    summary: "ایمیل مارکتینگ و خبرنامه، روی سرور خودت",
    description: "لیست مشترک، قالب ایمیل و گزارش ارسال رو داره و چون روی سرور خودته، هزینه‌ات با بزرگ شدن لیستت یهو نمی‌پره بالا. برای خبرنامه و ایمیل‌های دوره‌ای ساخته شده.",
    websiteUrl: "https://listmonk.app", logo: "listmonk.png",
    pricingModel: "free", license: "AGPL-3.0",
    repositoryUrl: "https://github.com/knadh/listmonk",
    githubStars: "24845", lastUpdate: "آذر ۱۴۰۵", persianSupport: null, originCountry: null,
    famous: { name: "Mailchimp", slug: "mailchimp", websiteUrl: "https://mailchimp.com", logo: "mailchimp.png" },
    reason: "خبرنامه و ایمیل مارکتینگ بدون هزینه اشتراک ماهانه",
  },
  {
    name: "دیدار", slug: "didar", kind: "ir",
    summary: "CRM ابری ایرانی برای تیم فروش، با پشتیبانی فارسی",
    description: "مشتری، معامله و پیگیری فروش رو یه جا نگه می‌داره و برای تیم فروش ایرانی ساخته شده. پرداختش تومانیه، پشتیبانی فارسی داره و ۱۵ روز می‌تونی رایگان امتحانش کنی.",
    websiteUrl: "https://didar.me", logo: "didar.png",
    pricingModel: "paid", pricingLabel: "اشتراک هر کاربر", trial: "۱۵ روز",
    persianSupport: true, originCountry: "ایران",
    famous: { name: "HubSpot", slug: "hubspot", websiteUrl: "https://www.hubspot.com", logo: "hubspot.png" },
    reason: "CRM فارسی با پرداخت تومانی و پشتیبانی داخل ایران",
  },
  {
    name: "لیارا", slug: "liara", kind: "ir",
    summary: "استقرار اپ و دیتابیس روی زیرساخت ایران، با پرداخت تومانی",
    description: "کدت رو می‌دی و اپت بالا میاد، بدون درگیر شدن با تنظیمات سرور. دیتاسنترش ایرانه، مستندات و پشتیبانی فارسی داره و هزینه‌اش ساعتی از کیف پولت کم می‌شه.",
    websiteUrl: "https://liara.ir", logo: "liara.png",
    pricingModel: "usage_based", pricingLabel: "پرداخت بر اساس مصرف",
    persianSupport: true, originCountry: "ایران",
    famous: { name: "Heroku", slug: "heroku", websiteUrl: "https://www.heroku.com", logo: "heroku.jpg" },
    reason: "استقرار ساده اپ با زیرساخت ایران و پرداخت تومانی",
  },
  {
    name: "کاوه‌نگار", slug: "kavenegar", kind: "ir",
    summary: "وب‌سرویس پیامک و کد تأیید برای سایت و اپلیکیشن",
    description: "برای پیامک اطلاع‌رسانی و کد تأیید ورود ساخته شده و API ساده‌ای داره. پلن استانداردش رایگانه و برای شروع، اعتبار آزمایشی هم می‌ده تا قبل از خرید تستش کنی.",
    websiteUrl: "https://kavenegar.com", logo: "kavenegar.png",
    pricingModel: "freemium", pricingLabel: "رایگان + اشتراک", trial: "اعتبار آزمایشی",
    persianSupport: true, originCountry: "ایران",
    famous: { name: "Twilio", slug: "twilio", websiteUrl: "https://www.twilio.com", logo: "twilio.png" },
    reason: "پیامک و کد تأیید با خطوط ایران و پرداخت تومانی",
  },
];

