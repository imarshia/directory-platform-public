/**
 * Small safe Markdown renderer shared by the admin preview and the public
 * article page. HTML is escaped first, then a limited set of constructs is
 * rendered: headings, bold, italic, https links, unordered and ordered
 * lists, and paragraphs. No raw HTML from the source ever reaches output.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(text: string): string {
  let out = escapeHtml(text);
  // Links: https only. The URL was escaped above, so quotes cannot break out.
  out = out.replace(
    /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,
    (match, label: string, rawUrl: string) => {
      try {
        const url = new URL(rawUrl.replace(/&amp;/g, "&"));
        if (
          url.protocol !== "https:" ||
          !url.hostname.includes(".") ||
          url.username ||
          url.password
        ) {
          return label;
        }
        const href = url.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
        return `<a href="${href}" rel="noopener noreferrer">${label}</a>`;
      } catch {
        return match;
      }
    },
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return out;
}

export function renderMarkdown(source: string): string {
  const blocks = source.replace(/\r\n/g, "\n").split(/\n{2,}/);
  const html: string[] = [];
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const lines = trimmed.split("\n").map((line) => line.trim());
    const heading = /^(#{1,3})\s+(.+)$/.exec(lines[0] ?? "");
    if (heading && lines.length === 1) {
      const level = (heading[1] ?? "#").length + 1; // h2..h4 inside article body
      html.push(`<h${level}>${renderInline(heading[2] ?? "")}</h${level}>`);
      continue;
    }
    if (lines.every((line) => /^[-*]\s+/.test(line))) {
      const items = lines
        .map((line) => `<li>${renderInline(line.replace(/^[-*]\s+/, ""))}</li>`)
        .join("");
      html.push(`<ul>${items}</ul>`);
      continue;
    }
    if (lines.every((line) => /^\d+[.)]\s+/.test(line))) {
      const items = lines
        .map(
          (line) => `<li>${renderInline(line.replace(/^\d+[.)]\s+/, ""))}</li>`,
        )
        .join("");
      html.push(`<ol>${items}</ol>`);
      continue;
    }
    html.push(`<p>${renderInline(lines.join(" "))}</p>`);
  }
  return html.join("\n");
}
