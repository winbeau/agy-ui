/** Files may only bring their own bytes: nothing in a preview loads from the network. */
const POLICY = "default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'";

/** `about:srcdoc` as the base keeps links inside the page working and leaves every other relative
 * address without a target; without it they would point into the app. */
const HEAD = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><base href="about:srcdoc">`;

const DOCTYPE = /^(?:\s|<!--[\s\S]*?-->)*<!doctype[^>]*>/i;

/** The source of a sandboxed frame. The policy goes first, but after a doctype, which decides how
 * the page is laid out. */
export function sandboxDocument(html: string, css = "") {
  const doctype = DOCTYPE.exec(html)?.[0] ?? "";
  return `${doctype || "<!doctype html>"}${HEAD}${css && `<style>${css}</style>`}${html.slice(doctype.length)}`;
}
