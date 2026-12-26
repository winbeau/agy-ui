import { expect, it } from "vitest";
import { waitingOn } from "~/components/drawer/swarm/graphModel";
import { swarmOverview } from "~/components/drawer/swarm/overviewModel";
import { isSwarmLive, memberState, swarmPlan } from "~/lib/swarm";
import { buildSwarms, postNext, readArtifact, readBoard, summaryOf } from "./swarm";

const now = new Date(2026, 11, 6, 12).getTime();

it("answers a read like the core: after a sequence number, from the tail", () => {
  const [live] = buildSwarms(now);
  const { lastSeq } = live!.board;
  expect(readBoard(live!, 0).messages).toHaveLength(lastSeq);
  expect(readBoard(live!, 0, 5).messages.map((entry) => entry.seq)).toEqual([4, 3, 2, 1, 0].map((back) => lastSeq - back));
  expect(readBoard(live!, lastSeq).messages).toEqual([]);
  expect(readBoard(live!, 0, 5).totalMessages).toBe(lastSeq);
});

it("gains a message while watched", () => {
  const [live, finished] = buildSwarms(now);
  const before = live!.board.lastSeq;
  expect(postNext(live!, now + 1000)).toBe(true);
  expect(readBoard(live!, before).messages.map((entry) => entry.seq)).toEqual([before + 1]);
  expect(summaryOf(live!)).toMatchObject({ lastSeq: before + 1, messageCount: before + 1, updatedAt: now + 1000 });
  expect(postNext(finished!)).toBe(false);
});

it("covers a live and an abandoned swarm", () => {
  const [live, finished] = buildSwarms(now);
  expect(isSwarmLive(summaryOf(live!), now)).toBe(true);
  expect(summaryOf(finished!).activeCount).toBeGreaterThan(0);
  expect(isSwarmLive(summaryOf(finished!), now)).toBe(false);
  expect(new Set(live!.board.members.map(memberState))).toEqual(new Set(["working", "waiting", "killed"]));
  expect(swarmPlan(finished!.board).groups[0]!.owners).toEqual(["index-writer", "index-reader"]);
  expect(swarmPlan(finished!.board).goal?.title).toBe("Search for the field notes");
});

it("shows every state of a task and a thread", () => {
  const model = swarmOverview(buildSwarms(now)[0]!.board);
  expect(Object.entries(model.counts).filter(([, count]) => count === 0)).toEqual([]);
  expect(new Set(model.cards.map((card) => card.state))).toEqual(new Set(["needs", "stuck", "moving", "review", "queued", "done"]));
  const { members, messages } = buildSwarms(now)[0]!.board;
  expect(waitingOn(model, members, messages)).toEqual([{ from: "copy-i18n", to: "panel-shell" }]);
});

it("serves every listed artifact with its listed size", () => {
  for (const swarm of buildSwarms(now))
    for (const { relPath, sizeBytes } of swarm.board.artifacts) expect(readArtifact(swarm, relPath)?.sizeBytes).toBe(sizeBytes);
  expect(readArtifact(buildSwarms(now)[0]!, "../secret")).toBeNull();
});
