import { describe, expect, it } from "vitest";
import type { SwarmArtifact } from "~/api/types";
import { artifactRef, clip, findArtifact, formatJson, groupArtifacts, imageSrc } from "./artifactModel";

const artifact = (relPath: string, kind = "markdown", updatedAt = 1): SwarmArtifact => ({
  name: relPath.split("/").at(-1)!,
  relPath,
  path: `/brain/${relPath}`,
  kind,
  sizeBytes: 10,
  updatedAt,
});

describe("artifact lists", () => {
  it("groups by kind, newest first, and falls back to the extension", () => {
    const groups = groupArtifacts([artifact("a.md", "markdown", 1), artifact("b.md", "markdown", 5), artifact("s.PNG", "", 2), artifact("log.jsonl", "", 3)]);
    expect(groups.document.map((entry) => entry.relPath)).toEqual(["b.md", "a.md"]);
    expect(groups.image.map((entry) => entry.relPath)).toEqual(["s.PNG"]);
    expect(groups.data.map((entry) => entry.relPath)).toEqual(["log.jsonl"]);
  });
});

describe("artifact references", () => {
  const sources = [
    { sessionId: "own", artifacts: [artifact("plan.md", "markdown", 7)] },
    { sessionId: "lead", artifacts: [artifact("plan.md", "markdown", 9), artifact("scratch/report.md")] },
  ];

  it("tells equal paths of two conversations apart", () => {
    expect(findArtifact(artifactRef("own", "own", "plan.md"), sources)).toMatchObject({ sessionId: "own", artifact: { updatedAt: 7 } });
    expect(findArtifact(artifactRef("own", "lead", "plan.md"), sources)).toMatchObject({ sessionId: "lead", artifact: { updatedAt: 9 } });
  });

  it("finds a plain path in the coordinator's list too", () => {
    expect(findArtifact("scratch/report.md", sources).sessionId).toBe("lead");
  });

  it("still names an artifact that no list has", () => {
    expect(findArtifact("gone/old.md", sources)).toMatchObject({ sessionId: "own", artifact: { name: "old.md", relPath: "gone/old.md" } });
    expect(findArtifact("/lead/gone.md", [{ sessionId: "own", artifacts: null }])).toMatchObject({ sessionId: "lead", artifact: { relPath: "gone.md" } });
  });
});

describe("artifact contents", () => {
  it("indents JSON like JSON.stringify but keeps every digit", () => {
    const value = { a: [], b: {}, c: [1, { d: 'x, "y": {z}' }], e: null };
    expect(formatJson(JSON.stringify(value)).text).toBe(JSON.stringify(value, null, 2));
    expect(formatJson('{"id":12345678901234567890}').text).toBe('{\n  "id": 12345678901234567890\n}');
  });

  it("reads JSON Lines record by record and leaves other text alone", () => {
    expect(formatJson('{"a":1}\n\n{"b":2}\n').text).toBe('{\n  "a": 1\n}\n{\n  "b": 2\n}');
    expect(formatJson("{broken").text).toBe("{broken");
    expect(formatJson("").text).toBe("");
  });

  it("stops at the limit", () => {
    expect(formatJson(JSON.stringify(Array.from({ length: 100 }, (_, index) => index)), 50)).toMatchObject({ truncated: true });
    expect(clip("abcd", 4)).toEqual({ text: "abcd", truncated: false });
    expect(clip("abcde", 4)).toEqual({ text: "abcd", truncated: true });
  });

  it("builds image sources from bytes and from SVG text", () => {
    expect(imageSrc({ mime: "image/png", text: null, base64: "AA==" })).toBe("data:image/png;base64,AA==");
    expect(imageSrc({ mime: "image/svg+xml", text: '<svg fill="#fff"/>', base64: null })).toBe("data:image/svg+xml;charset=utf-8,%3Csvg%20fill%3D%22%23fff%22%2F%3E");
    expect(imageSrc({ mime: "image/png", text: null, base64: null })).toBeNull();
  });
});
