import { sanitizeDocument } from "./sanitize";

export interface RenderedDocument {
  html: string;
  css: string;
  /** CSS pixels the document was laid out for. A narrower panel scales it down. */
  width: number;
}

/** Word writes bullets as codes of its Symbol and Wingdings fonts, which mean nothing to any other font. */
const SYMBOLS: Record<string, string> = { f02d: "–", f06c: "●", f06e: "■", f06f: "○", f071: "❑", f075: "◆", f076: "❖", f0a7: "▪", f0a8: "◻", f0b7: "•", f0d8: "➢", f0e0: "→", f0fc: "✓", f0fe: "☑" };

export function readableSymbols(html: string) {
  return html
    .replace(/\\(f0[0-9a-f]{2})[ ]?/gi, (escape, code: string) => SYMBOLS[code.toLowerCase()] ?? escape)
    .replace(/[\uf020-\uf0ff]/g, (symbol) => SYMBOLS[symbol.charCodeAt(0).toString(16)] ?? symbol);
}

const PAGE_CSS = "html{background:#e9eaed}body{margin:0;padding:16px;color:#000;font-family:Arial,sans-serif}";

export async function renderWord(file: Blob): Promise<RenderedDocument> {
  const { renderAsync } = await import("docx-preview");
  const body = document.createElement("div");
  const styles = document.createElement("div");
  await renderAsync(file, body, styles, { inWrapper: false, useBase64URL: true, renderAltChunks: false });
  const widths = [...body.querySelectorAll<HTMLElement>("section.docx")].map((page) => toPixels(page.style.width));
  return {
    html: await sanitizeDocument(readableSymbols(`${styles.innerHTML}${body.innerHTML}`)),
    css: `${PAGE_CSS}section.docx{box-sizing:border-box;background:#fff;margin:0 auto 16px!important;box-shadow:0 1px 3px rgb(0 0 0/.18)}`,
    width: Math.max(...widths, 480) + 32,
  };
}

function toPixels(length: string) {
  const value = Number.parseFloat(length);
  if (!Number.isFinite(value)) return 0;
  return length.endsWith("pt") ? (value * 96) / 72 : value;
}

const SLIDE_WIDTH = 960;

export async function renderSlides(file: Blob): Promise<RenderedDocument> {
  const { pptxToHtml } = await import("@jvmr/pptx-to-html");
  const slides = await pptxToHtml(await file.arrayBuffer());
  const html = slides.map((slide, index) => `<figure><div>${slide}</div><figcaption>${index + 1}</figcaption></figure>`).join("");
  return {
    html: await sanitizeDocument(html),
    css: `${PAGE_CSS}figure{margin:0 auto 20px;width:max-content}figure>div{overflow:hidden;background:#fff;border-radius:6px;box-shadow:0 1px 3px rgb(0 0 0/.18)}figcaption{padding-top:6px;text-align:center;font-size:13px;color:#5f6368}`,
    width: Math.max(SLIDE_WIDTH, ...slides.map(slideWidth)) + 32,
  };
}

/** The converter puts a slide's size on its outermost element. */
function slideWidth(html: string) {
  return toPixels(/^[^>]*?\bwidth:\s*([\d.]+px)/.exec(html)?.[1] ?? "");
}
