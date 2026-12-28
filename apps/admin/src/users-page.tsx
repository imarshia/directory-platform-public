import { useEffect, useMemo, useState } from "react";
import { Button, Chip } from "@heroui/react";
import { Copy, Download, Search } from "lucide-react";
import { api, type RegisteredUser } from "./lib/api";


export function UsersPage() {
  const [users, setUsers] = useState<RegisteredUser[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [subscribers, setSubscribers] = useState<
    { id: string; email: string; source: string; status: string; createdAt: string }[]
  >([]);

  useEffect(() => {
    api.users()
      .then((data) => setUsers(data.users))
      .catch(() => setError("بارگذاری کاربران ناموفق بود."))
      .finally(() => setLoading(false));
    api.newsletter().then((d) => setSubscribers(d.subscribers)).catch(() => {});
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [users, query]);

  function exportCsv() {
    const rows = [
      ["name", "email", "role", "registered_at", "comments"],
      ...filtered.map((u) => [u.name, u.email, u.role, u.createdAt, String(u.comments)]),
    ];
    const csv = rows
      .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "directory-users.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyEmails() {
    await navigator.clipboard.writeText(filtered.map((u) => u.email).join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold">کاربران ثبت‌نام‌شده</h1>
          <p className="mt-2 text-body-sm text-muted">
            {users.length} کاربر با ورود گوگل ثبت‌نام کرده‌اند. ایمیل‌ها برای
            ایمیل مارکتینگ از اینجا خروجی گرفته می‌شوند.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onPress={copyEmails} isDisabled={!filtered.length}>
            <Copy size={16} aria-hidden /> {copied ? "کپی شد" : "کپی ایمیل‌ها"}
          </Button>
          <Button onPress={exportCsv} isDisabled={!filtered.length}>
            <Download size={16} aria-hidden /> خروجی CSV
          </Button>
        </div>
      </div>

      <label className="mt-6 flex max-w-md items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2">
        <Search size={18} aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="جستجو با نام یا ایمیل"
          className="w-full bg-transparent outline-none"
        />
      </label>

      {loading ? (
        <p className="mt-8 text-muted">در حال بارگذاری...</p>
      ) : error ? (
        <p className="mt-8 text-red-600">{error}</p>
      ) : filtered.length === 0 ? (
        <section className="mt-8 rounded-xl border border-dashed border-border bg-surface p-8 text-center">
          <p className="text-h3 font-semibold">هنوز کاربری ثبت‌نام نکرده است</p>
          <p className="mx-auto mt-3 max-w-xl text-body-sm text-muted">
            هرکسی با گوگل وارد سایت شود، نام و ایمیلش اینجا نمایش داده می‌شود.
          </p>
        </section>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full text-right">
            <thead>
              <tr className="border-b border-border text-body-sm text-muted">
                <th className="p-4 font-semibold">کاربر</th>
                <th className="p-4 font-semibold">ایمیل</th>
                <th className="p-4 font-semibold">نقش</th>
                <th className="p-4 font-semibold">دیدگاه‌ها</th>
                <th className="p-4 font-semibold">تاریخ ثبت‌نام</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id} className="border-b border-border last:border-0">
                  <td className="p-4">
                    <span className="flex items-center gap-3">
                      {u.image ? (
                        <img src={u.image} alt="" className="h-9 w-9 rounded-full object-cover" />
                      ) : (
                        <span className="grid h-9 w-9 place-items-center rounded-full bg-orange-100 font-bold text-orange-700">
                          {u.name.trim().charAt(0) || "؟"}
                        </span>
                      )}
                      <span className="font-semibold">{u.name}</span>
                    </span>
                  </td>
                  <td className="p-4" dir="ltr">{u.email}</td>
                  <td className="p-4">
                    <Chip size="sm" variant="soft">
                      {u.role === "admin" ? "مدیر" : "کاربر"}
                    </Chip>
                  </td>
                  <td className="p-4">{u.comments}</td>
                  <td className="p-4">
                    {new Date(u.createdAt).toLocaleDateString("fa-IR")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="mt-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-h2 font-bold">مشترکان خبرنامه</h2>
            <p className="mt-2 text-body-sm text-muted">
              {subscribers.length} نفر از فرم فوتر عضو خبرنامه شده‌اند. این‌ها
              رضایت ایمیل مارکتینگ داده‌اند.
            </p>
          </div>
          <Button
            variant="outline"
            isDisabled={!subscribers.length}
            onPress={async () => {
              await navigator.clipboard.writeText(subscribers.map((s) => s.email).join("\n"));
            }}
          >
            <Copy size={16} aria-hidden /> کپی ایمیل مشترکان
          </Button>
        </div>
        {subscribers.length > 0 && (
          <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-border text-body-sm text-muted">
                  <th className="p-4 font-semibold">ایمیل</th>
                  <th className="p-4 font-semibold">منبع</th>
                  <th className="p-4 font-semibold">تاریخ عضویت</th>
                </tr>
              </thead>
              <tbody>
                {subscribers.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0">
                    <td className="p-4" dir="ltr">{s.email}</td>
                    <td className="p-4">{s.source === "footer" ? "فوتر" : s.source}</td>
                    <td className="p-4">{new Date(s.createdAt).toLocaleDateString("fa-IR")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}