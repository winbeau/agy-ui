const WINDOWS = /^(?:[A-Za-z]:|\\\\)/;

/** The absolute path of an entry named by its slash-separated path inside a folder. */
export function joinPath(root: string, path: string) {
  if (!path) return root;
  if (WINDOWS.test(root)) return `${root.replace(/[\\/]+$/, "")}\\${path.replace(/\//g, "\\")}`;
  return `${root.replace(/\/+$/, "")}/${path}`;
}

export function childPath(folder: string, name: string) {
  return folder ? `${folder}/${name}` : name;
}

export function splitPath(path: string) {
  const index = path.lastIndexOf("/");
  return { dir: path.slice(0, Math.max(0, index)), name: path.slice(index + 1) };
}

/** The folders above a path, from the root "" down. */
export function ancestors(path: string) {
  if (!path) return [];
  return path.split("/").map((_, index, parts) => parts.slice(0, index).join("/"));
}
