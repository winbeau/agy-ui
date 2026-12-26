import type { SwarmArtifactResult } from "~/api/types";

const LIMIT = 32 * 1024 * 1024;

interface Held {
  size: number;
  result: Promise<SwarmArtifactResult>;
}

export function contentKey(sessionId: string, relPath: string, updatedAt: number) {
  return `${sessionId}\n${relPath}\n${updatedAt}`;
}

/** Artifact contents by version. The least recently used ones go first once together they outgrow
 * the limit; a failed read is not kept. */
export class ContentCache {
  private readonly held = new Map<string, Held>();
  private total = 0;

  constructor(private readonly limit = LIMIT) {}

  has(key: string) {
    return this.held.has(key);
  }

  read(key: string, load: () => Promise<SwarmArtifactResult>) {
    const hit = this.held.get(key);
    if (hit) {
      this.held.delete(key);
      this.held.set(key, hit);
      return hit.result;
    }
    const entry: Held = { size: 0, result: load() };
    this.held.set(key, entry);
    entry.result.then(
      (result) => {
        entry.size = (result.text?.length ?? 0) + (result.base64?.length ?? 0) + 1;
        this.total += entry.size;
        this.trim(key);
      },
      () => this.held.delete(key),
    );
    return entry.result;
  }

  private trim(newest: string) {
    for (const [key, { size }] of this.held) {
      if (this.total <= this.limit) return;
      if (key === newest || size === 0) continue;
      this.held.delete(key);
      this.total -= size;
    }
  }
}
