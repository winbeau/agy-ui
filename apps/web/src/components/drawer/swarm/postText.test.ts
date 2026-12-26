import { expect, it } from "vitest";
import { briefTitle, linkPosts, plainLine, postLine, saysDone, shortModel, shortTitle } from "./postText";

it("reads Markdown as one plain line", () => {
  expect(plainLine("## Result\n\n- **Fast**: `9 ms`, see [the report](report.md)\n1. Next")).toBe("Result Fast: 9 ms, see the report Next");
  expect(plainLine("Measured:\n\n| Query | Time |\n| --- | --- |\n| heron | 6 ms |")).toBe("Measured:");
  expect(postLine("@lead @ui **[done]** The pane is in.")).toBe("The pane is in.");
});

it("knows a finished task from an interim report", () => {
  const done = ["[done] Tier 2 measured", "@lead `[done]`: shipped", "@lead Reader and watcher are done.", "Review approved, nothing left.", "全部已完成"];
  const open = ["Numbers for a long board", "@lead This is not done yet.", "I will report once it is done", "Halfway.\n\nThe first part is done."];
  expect(done.map(saysDone)).toEqual(done.map(() => true));
  expect(open.map(saysDone)).toEqual(open.map(() => false));
});

it("shortens titles", () => {
  expect(shortTitle("Update the scatter op (x2) with four keys.")).toBe("Update the scatter op with four keys");
  expect(shortTitle(Array.from({ length: 20 }, (_, index) => `w${index}`).join(" "))).toMatch(/w13…$/);
});

it("takes the work out of a brief", () => {
  expect(briefTitle("@critic You are critic, a harsh reader of plans. Report daily.", "critic")).toBe("Harsh reader of plans.");
  expect(briefTitle("@ui Your task is to build the sidebar.", "ui")).toBe("Build the sidebar.");
  expect(briefTitle("Read the files", "ui")).toBe("Read the files");
});

it("drops only the usual efforts from a model", () => {
  expect(["gemini-4-neon-high", "gemini-4-neon-xhigh", "claude-opus-5-5"].map(shortModel)).toEqual(["gemini-4-neon", "gemini-4-neon-xhigh", "claude-opus-5-5"]);
});

it("links the posts a message names", () => {
  expect(linkPosts("See #540 and **#12**.", 548)).toBe("See [#540](#540) and **[#12](#12)**.");
  const kept = ["`#540`", "```\n#540\n```", "[#540](x)", "https://x.dev/#540", "issue#540", "#999", "# 540", "#540px", "&#540;"];
  expect(kept.map((text) => linkPosts(text, 548))).toEqual(kept);
});
