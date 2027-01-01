/**
 * Allowlist HTML sanitizer for admin-authored article bodies.
 * No script, style element, iframe, form, event handler, or unsafe URL
 * survives. Classes and a filtered inline style attribute are kept so
 * designed article blocks (cards, tables, CTAs) render like authored.
 */
const ALLOWED = new Set(
  "a abbr article aside b blockquote br caption cite code col colgroup dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img li mark nav ol p pre q s section small span strong sub summary sup table tbody td tfoot th thead time tr u ul".split(" "),
);
const DROP_CONTENT = new Set(
  "script iframe object embed form textarea select button input svg math link meta title head noscript template frame frameset applet base".split(" "),
);
const VOID = new Set(["br", "hr", "img", "col"]);
const GLOBAL_ATTRS = new Set(["class", "id", "dir", "lang", "title", "style", "aria-label", "aria-hidden", "role"]);
const TAG_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "target", "rel"]),
  img: new Set(["src", "alt", "width", "height", "loading", "decoding"]),
  td: new Set(["colspan", "rowspan", "align"]),
  th: new Set(["colspan", "rowspan", "scope", "align"]),
  time: new Set(["datetime"]),
  ol: new Set(["start", "type"]),
  li: new Set(["value"]),
  details: new Set(["open"]),
};
const SAFE_STYLE_PROPS = new Set(
  "content align-content align-items align-self aspect-ratio background-image bottom box-decoration-break clear cursor flex-basis flex-grow flex-shrink float font-family grid grid-area grid-column grid-row grid-template-areas grid-template-rows inset justify-items justify-self left list-style-position object-position order overflow-x overflow-y place-items pointer-events position resize right scroll-margin scroll-margin-top text-indent text-overflow text-shadow top transform transform-origin transition user-select visibility word-spacing z-index align-items background background-color border border-bottom border-color border-left border-radius border-right border-style border-top border-width box-shadow box-sizing color direction display flex flex-direction flex-wrap font-size font-style font-weight gap grid-template-columns height justify-content letter-spacing line-height list-style list-style-type margin margin-bottom margin-left margin-right margin-top max-height max-width min-height min-width object-fit opacity overflow padding padding-bottom padding-left padding-right padding-top text-align text-decoration text-transform vertical-align white-space width word-break".split(" "),
);

function safeCodePoint(n: number): string {
  return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "\uFFFD";
}
function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d: string) => safeCodePoint(parseInt(d, 10)))
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, "\u00a0")
    .replace(/&amp;/gi, "&");
}
function escapeText(text: string): string {
  return decodeEntities(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeAttr(text: string): string {
  return escapeText(text).replace(/"/g, "&quot;");
}
function safeUrl(raw: string): string | null {
  const value = decodeEntities(raw).replace(/[\u0000-\u0020\u007f]/g, "");
  if (value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) return value;
  if (value.startsWith("#")) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password) return url.href;
    if (url.protocol === "mailto:" || url.protocol === "tel:") return value;
  } catch { return null; }
  return null;
}
function safeStyle(raw: string): string {
  const out: string[] = [];
  for (const decl of decodeEntities(raw).split(";")) {
    const idx = decl.indexOf(":");
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl.slice(idx + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop) && !/^--[a-z0-9-]+$/.test(prop)) continue;
    if (/url\s*\(|expression|javascript:|-moz-binding|behavior|@import|[<>\\]/i.test(value)) continue;
    if (prop === "position" && !/^(static|relative|absolute)(\s*!important)?$/i.test(value)) continue;
    if (prop === "z-index" && Math.abs(parseInt(value, 10) || 0) > 100) continue;
    out.push(`${prop}:${prop==="font-family"?value.replace(/\bVazirmatn\b(?! Variable)/g,"'Vazirmatn Variable'"):value}`);
  }
  return out.join(";");
}


function safeCss(css: string): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@import[^;]+;/gi, "").replace(/@font-face\s*\{[^}]*\}/gi, "");
  const rules: string[] = [];
  const parse = (input: string) => {
    let i = 0;
    while (i < input.length) {
      const open = input.indexOf("{", i); if (open < 0) break;
      const selector = input.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < input.length && depth) { if (input[j] === "{") depth++; else if (input[j] === "}") depth--; j++; }
      const body = input.slice(open + 1, j - 1); i = j;
      if (/^@media\b/i.test(selector)) {
        if (!/url|expression/i.test(selector)) { const before = rules.length; parse(body); const inner = rules.splice(before); if (inner.length) rules.push(`${selector}{${inner.join("")}}`); }
        continue;
      }
      if (selector.startsWith("@")) continue;
      const scoped = selector.split(",").map((part) => {
        let sel = part.trim().replace(/\s+/g, " ");
        if (!sel || /[<>{}\\]/.test(sel)) return "";
        sel = sel.replace(/^(html|body|:root)(?=$|[\s.#:\[])/i, ".article-body");
        return sel.startsWith(".article-body") ? sel : `.article-body ${sel}`;
      }).filter(Boolean);
      const decls = safeStyle(body);
      if (scoped.length && decls) rules.push(`${scoped.join(",")}{${decls}}`);
    }
  };
  parse(clean);
  return rules.join("");
}

export function sanitizeArticleHtml(source: string): string {
  const styles: string[] = [];
  const input = source.replace(/<!--[\s\S]*?-->/g, "").replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_, css: string) => {
    const safe = safeCss(css); if (safe) styles.push(safe); return "";
  });
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z_:][a-zA-Z0-9_:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'`=<>]+))?)*)\s*(\/?)>/g;
  let out = "";
  let last = 0;
  let dropDepth = 0;
  let match: RegExpExecArray | null;
  const open: string[] = [];
  while ((match = tokenRe.exec(input)) !== null) {
    const text = input.slice(last, match.index);
    if (!dropDepth) out += escapeText(text);
    last = tokenRe.lastIndex;
    const closing = match[1] === "/";
    const tag = (match[2] ?? "").toLowerCase();
    const VOID_DROP = new Set(["input", "link", "meta", "base", "embed", "frame"]);
    if (DROP_CONTENT.has(tag)) {
      if (VOID_DROP.has(tag)) continue;
      if (!closing && match[4] !== "/") dropDepth++;
      else if (closing && dropDepth) dropDepth--;
      continue;
    }
    if (dropDepth) continue;
    if (!ALLOWED.has(tag)) continue;
    if (closing) {
      const i = open.lastIndexOf(tag);
      if (i >= 0) {
        while (open.length > i) out += `</${open.pop()}>`;
      }
      continue;
    }
    const attrs: string[] = [];
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
    let am: RegExpExecArray | null;
    let href: string | null = null;
    let relTokens: string[] = [];
    let targetBlank = false;
    while ((am = attrRe.exec(match[3] ?? "")) !== null) {
      const name = (am[1] ?? "").toLowerCase();
      const value = am[2] ?? am[3] ?? am[4] ?? "";
      if (name.startsWith("on") || name === "srcset" || name === "formaction" || name === "xlink:href") continue;
      if (!GLOBAL_ATTRS.has(name) && !TAG_ATTRS[tag]?.has(name)) continue;
      if (name === "style") {
        const style = safeStyle(value);
        if (style) attrs.push(`style="${escapeAttr(style)}"`);
      } else if (name === "href" || name === "src") {
        const url = safeUrl(value);
        if (!url) continue;
        if (name === "href") href = url;
        attrs.push(`${name}="${escapeAttr(url)}"`);
      } else if (name === "rel") {
        relTokens = value.toLowerCase().split(/\s+/).filter((t) =>
          ["noopener", "noreferrer", "nofollow", "sponsored", "ugc"].includes(t));
      } else if (name === "target") {
        if (value === "_blank" || value === "_self") { attrs.push(`target="${value}"`); targetBlank = value === "_blank"; }
      } else if (name === "open") {
        attrs.push("open");
      } else {
        attrs.push(`${name}="${escapeAttr(value)}"`);
      }
    }
    if (tag === "a" && href) {
      if (/^https:/.test(href) || targetBlank) {
        for (const t of ["noopener", "noreferrer"]) if (!relTokens.includes(t)) relTokens.push(t);
      }
      if (relTokens.length) attrs.push(`rel="${relTokens.join(" ")}"`);
    }
    if (tag === "img" && !attrs.some((a) => a.startsWith("src="))) continue;
    out += `<${tag}${attrs.length ? " " + attrs.join(" ") : ""}>`;
    if (!VOID.has(tag)) {
      if (match[4] === "/") out += `</${tag}>`;
      else open.push(tag);
    }
  }
  if (!dropDepth) out += escapeText(input.slice(last));
  while (open.length) out += `</${open.pop()}>`;
  return (styles.length ? `<style>${styles.join("")}</style>` : "") + out;
}
