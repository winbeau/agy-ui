/** The folder the page is served from, with a slash at both ends: `/` in the product, deeper in the published demo. */
export const BASE_PATH = import.meta.env.BASE_URL;

/** The address of a route or a public file that is written as if the app were served from `/`. */
export function withBase(path: string, base = BASE_PATH) {
  return `${base}${path.replace(/^\//, "")}`;
}

/** The other way round: the route in the address of the page. */
export function withoutBase(pathname: string, base = BASE_PATH) {
  return pathname.startsWith(base) ? `/${pathname.slice(base.length)}` : pathname;
}
