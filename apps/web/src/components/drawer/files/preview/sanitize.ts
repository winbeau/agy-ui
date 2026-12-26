import type { Config, DOMPurify } from "dompurify";

let instance: Promise<DOMPurify> | null = null;

const localImage = /^(?:data:image\/|blob:)/i;

/** A purifier of its own, so that its hooks do not reach the other users of the library. */
function purifier() {
  instance ??= import("dompurify").then(({ default: create }) => {
    const purify = create(window);
    purify.addHook("afterSanitizeAttributes", (node) => {
      const href = node.getAttribute("href") ?? node.getAttribute("xlink:href");
      if (href && !href.startsWith("#") && !localImage.test(href)) {
        node.removeAttribute("href");
        node.removeAttribute("xlink:href");
        if (!node.hasAttribute("title")) node.setAttribute("title", href);
      }
      node.removeAttribute("target");
      const src = node.getAttribute("src");
      if (src && !localImage.test(src)) node.removeAttribute("src");
      node.removeAttribute("srcset");
    });
    return purify;
  });
  return instance;
}

const BLOCKED = ["script", "iframe", "object", "embed", "form", "input", "button", "textarea", "select", "link", "meta", "base", "foreignObject"];

const DOCUMENT: Config = { ADD_TAGS: ["style"], FORBID_TAGS: BLOCKED, FORCE_BODY: true };
const INLINE: Config = { FORBID_TAGS: [...BLOCKED, "style", "audio", "video", "source", "svg", "math"], FORBID_ATTR: ["style", "class", "id", "name"] };

/** HTML for a sandboxed frame. It keeps its own styles, which cannot leave the frame. */
export async function sanitizeDocument(html: string) {
  return (await purifier()).sanitize(html, DOCUMENT) as string;
}

/** HTML shown among the app's own elements, without styles, identifiers or outside addresses. */
export async function sanitizeInline(html: string) {
  return (await purifier()).sanitize(html, INLINE) as string;
}
