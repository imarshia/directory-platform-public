import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle, FontSize, LineHeight } from "@tiptap/extension-text-style";
import { Extension } from "@tiptap/core";
import { Color } from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import CharacterCount from "@tiptap/extension-character-count";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Code, Code2,
  Columns3, Eraser, Heading2, Heading3, Heading4, Highlighter, ImagePlus,
  Italic, Link2, Link2Off, List, ListOrdered, Minus, Pilcrow, Quote,
  Redo2, Rows3, Ruler, Strikethrough, Table2, Trash2, Underline, Undo2,
} from "lucide-react";
import { crud, type Row } from "./lib/api";

function Tool({ title, active, disabled, onClick, children }: {
  title: string; active?: boolean; disabled?: boolean;
  onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button type="button" title={title} aria-label={title} aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={`flex h-9 min-w-9 items-center justify-center rounded-md px-1.5 text-body-sm transition-colors disabled:opacity-35 ${
        active ? "bg-accent text-white" : "hover:bg-surface-2"}`}>
      {children}
    </button>
  );
}
const Sep = () => <span className="mx-1 h-6 w-px bg-border" aria-hidden />;


const BlockSpacing = Extension.create({
  name: "blockSpacing",
  addGlobalAttributes() {
    const attr = (prop: string) => ({
      default: null,
      parseHTML: (el: HTMLElement) => el.style.getPropertyValue(prop) || null,
      renderHTML: (attrs: Record<string, unknown>) => attrs[prop] ? { style: `${prop}:${attrs[prop]}` } : {},
    });
    return [{ types: ["paragraph", "heading", "blockquote", "bulletList", "orderedList"],
      attributes: { "margin-top": attr("margin-top"), "margin-bottom": attr("margin-bottom") } }];
  },
});

export function ArticleEditor({ value, onChange, media }: {
  value: string; onChange: (html: string) => void; media: Row[];
}) {
  const [mode, setMode] = useState<"visual" | "html">("visual");
  const [source, setSource] = useState(value);
  const [panel, setPanel] = useState<"link" | "image" | "table" | "spacing" | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkRel, setLinkRel] = useState("follow");
  const [linkBlank, setLinkBlank] = useState(true);
  const [alt, setAlt] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastEmitted = useRef(value);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: null, target: null } },
      }),
      TableKit.configure({ table: { resizable: true } }),
      Image.configure({ inline: false, allowBase64: false }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TextStyle, FontSize.configure({ types: ["textStyle", "paragraph", "heading"] }), LineHeight.configure({ types: ["textStyle", "paragraph", "heading"] }), BlockSpacing, Color, Highlight.configure({ multicolor: true }), CharacterCount,
    ],
    content: value || "<p></p>",
    editorProps: {
      attributes: {
        dir: "rtl", lang: "fa",
        class: "article-editor-content min-h-[420px] px-5 py-4 outline-none",
      },
    },
    onUpdate: ({ editor: e }) => {
      const html = e.getHTML();
      lastEmitted.current = html;
      setSource(html);
      onChange(html);
    },
  });

  useEffect(() => {
    if (editor && value !== lastEmitted.current && mode === "visual") {
      lastEmitted.current = value;
      setSource(value);
      editor.commands.setContent(value || "<p></p>", { emitUpdate: false });
    }
  }, [value, editor, mode]);

  if (!editor) return <p className="p-4 text-body-sm text-muted">در حال بارگذاری ویرایشگر...</p>;
  const e: Editor = editor;
  const words = e.storage.characterCount.words() as number;
  const chars = e.storage.characterCount.characters() as number;

  function switchMode(next: "visual" | "html") {
    if (next === "html") setSource(e.getHTML());
    else {
      lastEmitted.current = source;
      e.commands.setContent(source || "<p></p>", { emitUpdate: false });
      onChange(source);
    }
    setMode(next);
  }

  function openLink() {
    const attrs = e.getAttributes("link");
    setLinkUrl(String(attrs.href ?? ""));
    const rel = String(attrs.rel ?? "");
    setLinkRel(rel.includes("nofollow") ? "nofollow" : rel.includes("sponsored") ? "sponsored" : rel.includes("ugc") ? "ugc" : "follow");
    setLinkBlank(attrs.target === "_blank");
    setPanel(panel === "link" ? null : "link");
  }
  function applyLink() {
    const href = linkUrl.trim();
    if (!href) return;
    const relParts = [linkRel !== "follow" ? linkRel : "", linkBlank ? "noopener noreferrer" : ""].filter(Boolean);
    e.chain().focus().extendMarkRange("link")
      .setLink({ href, target: linkBlank ? "_blank" : null, rel: relParts.join(" ") || null })
      .run();
    setPanel(null);
  }
  async function upload(file: File) {
    setMsg("در حال آپلود تصویر...");
    try {
      const { item } = await crud.uploadMedia(file, alt.trim());
      const filename = String(item.filename ?? "");
      e.chain().focus().setImage({ src: `/media/${filename}`, alt: alt.trim() }).run();
      setMsg("تصویر وسط متن درج شد. با انتشار روی سایت می‌آید.");
      setPanel(null);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "آپلود ناموفق بود.");
    }
  }


  const blockType = e.isActive("heading") ? "heading" : e.isActive("blockquote") ? "blockquote" : e.isActive("bulletList") ? "bulletList" : e.isActive("orderedList") ? "orderedList" : "paragraph";
  const blockAttrs = e.getAttributes(blockType) as Record<string, string | null>;
  const px = (v: string | null | undefined) => v ? parseInt(v, 10) || 0 : 0;
  function setBlock(patch: Record<string, string | null>) {
    e.chain().focus().updateAttributes(blockType, patch).run();
  }
  const inputCls = "h-10 rounded-lg border border-border bg-field px-3 text-body-sm";

  return (
    <div className="rounded-xl border border-border bg-surface">
      <div className="sticky top-16 z-20 flex flex-wrap items-center gap-0.5 rounded-t-xl border-b border-border bg-surface px-2 py-1.5 shadow-sm" role="toolbar" aria-label="ابزارهای ویرایش متن">
        <Tool title="واگردانی" disabled={!e.can().undo()} onClick={() => e.chain().focus().undo().run()}><Undo2 size={17} /></Tool>
        <Tool title="انجام دوباره" disabled={!e.can().redo()} onClick={() => e.chain().focus().redo().run()}><Redo2 size={17} /></Tool>
        <Sep />
        <Tool title="پاراگراف" active={e.isActive("paragraph")} onClick={() => e.chain().focus().setParagraph().run()}><Pilcrow size={17} /></Tool>
        <Tool title="تیتر ۲" active={e.isActive("heading", { level: 2 })} onClick={() => e.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={17} /></Tool>
        <Tool title="تیتر ۳" active={e.isActive("heading", { level: 3 })} onClick={() => e.chain().focus().toggleHeading({ level: 3 }).run()}><Heading3 size={17} /></Tool>
        <Tool title="تیتر ۴" active={e.isActive("heading", { level: 4 })} onClick={() => e.chain().focus().toggleHeading({ level: 4 }).run()}><Heading4 size={17} /></Tool>
        <Sep />
        <Tool title="بولد" active={e.isActive("bold")} onClick={() => e.chain().focus().toggleBold().run()}><Bold size={17} /></Tool>
        <Tool title="ایتالیک" active={e.isActive("italic")} onClick={() => e.chain().focus().toggleItalic().run()}><Italic size={17} /></Tool>
        <Tool title="زیرخط" active={e.isActive("underline")} onClick={() => e.chain().focus().toggleUnderline().run()}><Underline size={17} /></Tool>
        <Tool title="خط‌خورده" active={e.isActive("strike")} onClick={() => e.chain().focus().toggleStrike().run()}><Strikethrough size={17} /></Tool>
        <Tool title="کد درون‌خطی" active={e.isActive("code")} onClick={() => e.chain().focus().toggleCode().run()}><Code size={17} /></Tool>
        <label title="رنگ متن" className="flex h-9 cursor-pointer items-center rounded-md px-1.5 hover:bg-surface-2">
          <span className="text-body-sm font-bold" style={{ color: String(e.getAttributes("textStyle").color ?? "inherit") }}>A</span>
          <input type="color" className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
            onChange={(ev) => e.chain().focus().setColor(ev.target.value).run()} />
        </label>
        <label title="هایلایت" className="flex h-9 cursor-pointer items-center rounded-md px-1.5 hover:bg-surface-2">
          <Highlighter size={16} />
          <input type="color" defaultValue="#fff3a3" className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
            onChange={(ev) => e.chain().focus().toggleHighlight({ color: ev.target.value }).run()} />
        </label>
        <Sep />
        <Tool title="راست‌چین" active={e.isActive({ textAlign: "right" })} onClick={() => e.chain().focus().setTextAlign("right").run()}><AlignRight size={17} /></Tool>
        <Tool title="وسط‌چین" active={e.isActive({ textAlign: "center" })} onClick={() => e.chain().focus().setTextAlign("center").run()}><AlignCenter size={17} /></Tool>
        <Tool title="چپ‌چین" active={e.isActive({ textAlign: "left" })} onClick={() => e.chain().focus().setTextAlign("left").run()}><AlignLeft size={17} /></Tool>
        <Tool title="جاستفای (تراز دوطرفه)" active={e.isActive({ textAlign: "justify" })} onClick={() => e.chain().focus().setTextAlign("justify").run()}><AlignJustify size={17} /></Tool>
        <Tool title="فاصله، اندازه و ارتفاع خط" active={panel === "spacing"} onClick={() => setPanel(panel === "spacing" ? null : "spacing")}><Ruler size={17} /></Tool>
        <Sep />
        <Tool title="لیست نقطه‌ای" active={e.isActive("bulletList")} onClick={() => e.chain().focus().toggleBulletList().run()}><List size={17} /></Tool>
        <Tool title="لیست شماره‌ای" active={e.isActive("orderedList")} onClick={() => e.chain().focus().toggleOrderedList().run()}><ListOrdered size={17} /></Tool>
        <Tool title="نقل‌قول" active={e.isActive("blockquote")} onClick={() => e.chain().focus().toggleBlockquote().run()}><Quote size={17} /></Tool>
        <Tool title="خط جداکننده" onClick={() => e.chain().focus().setHorizontalRule().run()}><Minus size={17} /></Tool>
        <Sep />
        <Tool title="افزودن یا ویرایش لینک" active={e.isActive("link")} onClick={openLink}><Link2 size={17} /></Tool>
        <Tool title="حذف لینک" disabled={!e.isActive("link")} onClick={() => e.chain().focus().unsetLink().run()}><Link2Off size={17} /></Tool>
        <Tool title="درج تصویر وسط متن" onClick={() => setPanel(panel === "image" ? null : "image")}><ImagePlus size={17} /></Tool>
        <Tool title="جدول" active={e.isActive("table")} onClick={() => setPanel(panel === "table" ? null : "table")}><Table2 size={17} /></Tool>
        <Sep />
        <Tool title="پاک کردن قالب‌بندی" onClick={() => e.chain().focus().unsetAllMarks().clearNodes().run()}><Eraser size={17} /></Tool>
        <span className="ms-auto flex items-center gap-1">
          <button type="button" onClick={() => switchMode("visual")}
            className={`h-9 rounded-md px-3 text-body-sm ${mode === "visual" ? "bg-accent font-semibold text-white" : "hover:bg-surface-2"}`}>دیداری</button>
          <button type="button" onClick={() => switchMode("html")}
            className={`flex h-9 items-center gap-1 rounded-md px-3 text-body-sm ${mode === "html" ? "bg-accent font-semibold text-white" : "hover:bg-surface-2"}`}>
            <Code2 size={15} /> HTML
          </button>
        </span>
      </div>


      {panel === "spacing" && (
        <div className="flex flex-wrap items-end gap-3 border-b border-border bg-surface-2/40 px-4 py-3">
          <label className="grid gap-1 text-caption font-semibold">فاصله از بالا (px)
            <input type="number" min={0} max={200} step={4} value={px(blockAttrs["margin-top"])}
              onChange={(ev) => setBlock({ "margin-top": `${Math.max(0, Number(ev.target.value) || 0)}px` })} className={`${inputCls} w-24`} /></label>
          <label className="grid gap-1 text-caption font-semibold">فاصله از پایین (px)
            <input type="number" min={0} max={200} step={4} value={px(blockAttrs["margin-bottom"])}
              onChange={(ev) => setBlock({ "margin-bottom": `${Math.max(0, Number(ev.target.value) || 0)}px` })} className={`${inputCls} w-24`} /></label>
          <label className="grid gap-1 text-caption font-semibold">اندازه فونت (px)
            <input type="number" min={10} max={72} value={px(blockAttrs.fontSize) || ""}
              placeholder="پیش‌فرض"
              onChange={(ev) => setBlock({ fontSize: ev.target.value ? `${ev.target.value}px` : null })} className={`${inputCls} w-24`} /></label>
          <label className="grid gap-1 text-caption font-semibold">ارتفاع خط
            <select value={blockAttrs.lineHeight ?? ""} onChange={(ev) => setBlock({ lineHeight: ev.target.value || null })} className={inputCls}>
              <option value="">پیش‌فرض</option><option value="1.4">۱٫۴ فشرده</option><option value="1.7">۱٫۷</option>
              <option value="1.9">۱٫۹</option><option value="2.1">۲٫۱ باز</option><option value="2.4">۲٫۴ خیلی باز</option>
            </select></label>
          <button type="button" className="h-10 rounded-lg border border-border px-4 text-body-sm"
            onClick={() => setBlock({ "margin-top": null, "margin-bottom": null, fontSize: null, lineHeight: null })}>بازنشانی این بلوک</button>
          <p className="w-full text-caption text-muted">روی پاراگراف یا تیتر موردنظر کلیک کن، بعد فاصله‌اش از متن قبلی و بعدی را تنظیم کن. روی همه مقاله‌ها اعمال می‌شود و در سایت عمومی هم همان دیده می‌شود.</p>
        </div>
      )}

      {panel === "link" && (
        <div className="flex flex-wrap items-end gap-3 border-b border-border bg-surface-2/40 px-4 py-3">
          <label className="grid gap-1 text-caption font-semibold">آدرس لینک
            <input dir="ltr" value={linkUrl} onChange={(ev) => setLinkUrl(ev.target.value)}
              placeholder="https://example.com" className={`${inputCls} w-72`} /></label>
          <label className="grid gap-1 text-caption font-semibold">نوع لینک برای سئو
            <select value={linkRel} onChange={(ev) => setLinkRel(ev.target.value)} className={inputCls}>
              <option value="follow">Follow (پیش‌فرض)</option>
              <option value="nofollow">Nofollow</option>
              <option value="sponsored">Sponsored (تبلیغاتی)</option>
              <option value="ugc">UGC (محتوای کاربر)</option>
            </select></label>
          <label className="flex h-10 items-center gap-2 text-body-sm">
            <input type="checkbox" checked={linkBlank} onChange={(ev) => setLinkBlank(ev.target.checked)} className="h-4 w-4" />
            در تب جدید باز شود
          </label>
          <button type="button" onClick={applyLink} className="h-10 rounded-lg bg-accent px-4 text-body-sm font-semibold text-white">اعمال لینک</button>
          <p className="w-full text-caption text-muted">اول کلمه یا جمله را انتخاب کن، بعد لینک بده.</p>
        </div>
      )}

      {panel === "image" && (
        <div className="border-b border-border bg-surface-2/40 px-4 py-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-caption font-semibold">متن جایگزین تصویر (Alt)
              <input value={alt} onChange={(ev) => setAlt(ev.target.value)} className={`${inputCls} w-64`} /></label>
            <button type="button" onClick={() => fileRef.current?.click()}
              className="h-10 rounded-lg bg-accent px-4 text-body-sm font-semibold text-white">آپلود و درج تصویر</button>
            <input ref={fileRef} type="file" hidden accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void upload(f); ev.target.value = ""; }} />
          </div>
          {media.length > 0 && (
            <>
              <p className="mt-3 text-caption font-semibold">یا از کتابخانه رسانه انتخاب کن:</p>
              <div className="mt-2 grid max-h-40 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6">
                {media.map((row) => (
                  <button key={row.id} type="button" title={String(row.altText ?? row.filename ?? "")}
                    onClick={() => {
                      e.chain().focus().setImage({
                        src: `/media/${String(row.filename ?? "")}`,
                        alt: alt.trim() || String(row.altText ?? ""),
                      }).run();
                      setPanel(null);
                    }}
                    className="overflow-hidden rounded-lg border border-border">
                    <img src={`/api/admin/media/${row.id}/file`} alt="" loading="lazy" className="h-14 w-full object-cover" />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {panel === "table" && (
        <div className="flex flex-wrap items-end gap-3 border-b border-border bg-surface-2/40 px-4 py-3">
          <label className="grid gap-1 text-caption font-semibold">ردیف
            <input type="number" min={1} max={30} value={rows} onChange={(ev) => setRows(Number(ev.target.value))} className={`${inputCls} w-20`} /></label>
          <label className="grid gap-1 text-caption font-semibold">ستون
            <input type="number" min={1} max={10} value={cols} onChange={(ev) => setCols(Number(ev.target.value))} className={`${inputCls} w-20`} /></label>
          <button type="button" className="h-10 rounded-lg bg-accent px-4 text-body-sm font-semibold text-white"
            onClick={() => { e.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run(); setPanel(null); }}>
            درج جدول
          </button>
          {e.isActive("table") && (
            <span className="flex flex-wrap gap-1">
              <Tool title="ردیف بعد" onClick={() => e.chain().focus().addRowAfter().run()}><Rows3 size={16} />+</Tool>
              <Tool title="حذف ردیف" onClick={() => e.chain().focus().deleteRow().run()}><Rows3 size={16} />−</Tool>
              <Tool title="ستون بعد" onClick={() => e.chain().focus().addColumnAfter().run()}><Columns3 size={16} />+</Tool>
              <Tool title="حذف ستون" onClick={() => e.chain().focus().deleteColumn().run()}><Columns3 size={16} />−</Tool>
              <Tool title="ادغام یا جدا کردن سلول" onClick={() => e.chain().focus().mergeOrSplit().run()}>ادغام</Tool>
              <Tool title="ردیف سربرگ" onClick={() => e.chain().focus().toggleHeaderRow().run()}>سربرگ</Tool>
              <Tool title="حذف جدول" onClick={() => { e.chain().focus().deleteTable().run(); setPanel(null); }}><Trash2 size={16} /></Tool>
            </span>
          )}
        </div>
      )}

      {mode === "visual" ? (
        <EditorContent editor={e} />
      ) : (
        <textarea dir="ltr" value={source} rows={24} spellCheck={false}
          onChange={(ev) => { setSource(ev.target.value); lastEmitted.current = ev.target.value; onChange(ev.target.value); }}
          className="w-full bg-field px-4 py-3 font-mono text-caption leading-6 outline-none"
          aria-label="کد HTML مقاله" />
      )}
      <div className="flex flex-wrap items-center gap-4 border-t border-border bg-surface-2/60 px-4 py-2 text-caption text-muted">
        <span>{words.toLocaleString("fa-IR")} کلمه</span>
        <span>{chars.toLocaleString("fa-IR")} نویسه</span>
        <span>زمان مطالعه تقریبی: {Math.max(1, Math.ceil(words / 180)).toLocaleString("fa-IR")} دقیقه</span>
        {msg && <span role="status">{msg}</span>}
      </div>
    </div>
  );
}
