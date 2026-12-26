import { expect, it } from "vitest";
import { docTitle } from "./docTitle";

it("turns a file name into a title", () => {
  expect(docTitle("dec26_150shot_playbook.md")).toBe("Dec26 150shot Playbook");
  expect(docTitle("artifacts/national-no1-battle-plan.md")).toBe("National No1 Battle Plan");
  expect(docTitle("README.md")).toBe("README");
  expect(docTitle("实施计划.md")).toBe("实施计划");
  expect(docTitle(".env")).toBe(".env");
});
