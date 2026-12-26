import { client } from "~/api/client";
import { useStore } from "~/state/store";
import { joinPath, splitPath } from "./paths";
import { revealFolder } from "./treeStore";

/** Opens a search result. `fs.find` also names folders without telling them apart, so the listing
 * around the path decides: a file goes to `onFile`, a folder opens in the tree. */
export async function openFound(cwd: string, path: string, onFile: (path: string) => void, onFolder: () => void) {
  const { dir, name } = splitPath(path);
  const { route } = useStore.getState();
  const folder = await client()
    .request("fs.list", { path: joinPath(cwd, dir) })
    .then(({ entries }) => entries.some((entry) => entry.isDir && entry.name === name))
    .catch(() => false);
  if (useStore.getState().route !== route) return;
  if (folder) {
    revealFolder(cwd, path);
    onFolder();
  } else onFile(path);
}
