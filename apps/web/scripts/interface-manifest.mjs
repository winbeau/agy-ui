import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = /(?<!\.test)\.tsx?$/;
const INVOKED = /invoke[^("]*\(\s*"([^"]+)"/g;

/** Everything the interface and the program around it say to each other: the messages of the core
 * and the names of the desktop shell's commands. */
function contract(srcDir) {
  const text = (path) => readFileSync(join(srcDir, path), "utf8").replaceAll("\r\n", "\n");
  const files = readdirSync(srcDir, { recursive: true }).filter((path) => SOURCE.test(path)).map((path) => path.replaceAll("\\", "/")).sort();
  const messages = files.filter((path) => path.startsWith("api/bindings/") || path === "api/protocol.ts");
  const commands = new Set(files.flatMap((path) => [...text(path).matchAll(INVOKED)].map(([, command]) => command)));
  const hash = createHash("sha256");
  for (const path of messages) hash.update(`${path}\0${text(path)}\0`);
  return hash.update([...commands].sort().join("\n")).digest("hex");
}

/** Writes interface.json: which version this build is and which contract it needs. A running core
 * serves a newer interface only if both contracts are equal (crates/verre-core/src/interface.rs). */
export function interfaceManifest({ srcDir, version }) {
  return {
    name: "agy-ui:interface-manifest",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "interface.json", source: JSON.stringify({ version, contract: contract(srcDir) }) });
    },
  };
}
