// Legacy language-prefixed routes from the old site (GSC report 2026-12-28).
// Workers Static Assets does not apply _redirects, so this tiny Worker runs
// first ONLY for /en and /fa paths (see assets.run_worker_first in
// wrangler.jsonc). Every other visit stays asset-only and never invokes
// Worker code.

const KNOWN_TARGETS = new Map<string, string>([
  ["", "/"],
  ["about", "/about/"],
  ["businesses", "/businesses/"],
  ["categories", "/categories/"],
  ["login", "/login/"],
]);

export function legacyRedirectTarget(pathname: string): string | null {
  const match = /^\/(?:en|fa)(?:\/(.*))?$/.exec(pathname);
  if (!match) return null;
  const rest = (match[1] ?? "").replace(/\/+$/, "");
  return KNOWN_TARGETS.get(rest) ?? "/";
}

export default {
  fetch(request: Request): Response {
    const url = new URL(request.url);
    const target = legacyRedirectTarget(url.pathname);
    if (target === null) {
      // Unreachable with run_worker_first scoped to /en and /fa, but never
      // swallow a request: hand it back as a plain 404.
      return new Response("Not found", { status: 404 });
    }
    return Response.redirect(`https://arshiasdrl.ir${target}`, 301);
  },
};
