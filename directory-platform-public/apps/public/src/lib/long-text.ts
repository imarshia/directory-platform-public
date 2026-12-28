export type LongTextSegment = { text: string; bold: boolean };
export type LongTextBlock =
  | { type: "heading"; segments: LongTextSegment[] }
  | { type: "paragraph"; segments: LongTextSegment[] }
  | { type: "list"; items: LongTextSegment[][] };

export function parseInline(text: string): LongTextSegment[] {
  const segments: LongTextSegment[] = [];
  const pattern = /\*\*([^*]+)\*\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) segments.push({ text: text.slice(last, match.index), bold: false });
    segments.push({ text: match[1] ?? "", bold: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), bold: false });
  return segments.filter((s) => s.text.length > 0);
}

/** Lightweight markup: «## » subheading, «- » bullets, **bold**. Plain text stays paragraphs. */
export function parseLongText(body: string): LongTextBlock[] {
  const blocks: LongTextBlock[] = [];
  const chunks = body.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean);
  for (const chunk of chunks) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    let list: LongTextSegment[][] | null = null;
    let paragraphLines: string[] = [];
    const flushParagraph = () => {
      if (paragraphLines.length) {
        blocks.push({ type: "paragraph", segments: parseInline(paragraphLines.join(" ")) });
        paragraphLines = [];
      }
    };
    const flushList = () => {
      if (list && list.length) blocks.push({ type: "list", items: list });
      list = null;
    };
    for (const line of lines) {
      if (line.startsWith("## ")) {
        flushParagraph(); flushList();
        blocks.push({ type: "heading", segments: parseInline(line.slice(3).trim()) });
      } else if (line.startsWith("- ")) {
        flushParagraph();
        if (!list) list = [];
        list.push(parseInline(line.slice(2).trim()));
      } else {
        flushList();
        paragraphLines.push(line);
      }
    }
    flushParagraph(); flushList();
  }
  return blocks;
}
