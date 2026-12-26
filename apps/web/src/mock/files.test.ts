import { expect, it } from "vitest";
import { conversations } from "./conversations";
import { projectChanges, projectFiles } from "./files";

it("lists only changes of files that exist and really differ", () => {
  for (const [project, changes] of Object.entries(projectChanges))
    for (const { path, status, before } of changes) {
      const now = projectFiles[project]![path];
      expect(now, path).toBeTruthy();
      if (status === "untracked") expect(before, path).toBeNull();
      else expect(before, path).not.toBe(now);
    }
});

it("keeps conversations in the sample projects", () => {
  expect(new Set(conversations.map(({ id }) => id)).size).toBe(conversations.length);
  for (const { project } of conversations) if (project) expect(Object.keys(projectFiles)).toContain(project);
});
