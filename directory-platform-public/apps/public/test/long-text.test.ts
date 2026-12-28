import { describe, expect, it } from "vitest";
import { parseLongText } from "../src/lib/long-text";

describe("parseLongText", () => {
  it("keeps plain paragraphs working", () => {
    const blocks = parseLongText("پاراگراف اول.\n\nپاراگراف دوم.");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({ type: "paragraph", segments: [{ text: "پاراگراف اول.", bold: false }] });
  });
  it("parses subheadings, bold and bullets", () => {
    const blocks = parseLongText("مقدمه **مهم** است.\n\n## محدودیتش چیه؟\n\n- مورد اول\n- مورد **دوم**");
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "heading", "list"]);
    const list = blocks[2];
    if (list.type === "list") expect(list.items[1]).toContainEqual({ text: "دوم", bold: true });
  });
  it("does not treat a lone dash or hash as markup", () => {
    const blocks = parseLongText("قیمت - کیفیت\n\n# هشتگ");
    expect(blocks.every((b) => b.type === "paragraph")).toBe(true);
  });
});
