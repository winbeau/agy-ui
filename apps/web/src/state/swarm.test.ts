import { beforeEach, expect, it, vi } from "vitest";
import type { SwarmMessage, SwarmSnapshot } from "~/api/types";

const request = vi.fn();
vi.mock("~/api/client", () => ({ client: () => ({ request }) }));
vi.mock("~/lib/primaryAgent", () => ({ primarySessionId: (id: string) => id }));
vi.mock("./toast", () => ({ errorMessage: (error: unknown) => String(error) }));

const { loadBoard, swarmUpdated, useSwarms } = await import("./swarm");

const message = (seq: number): SwarmMessage => ({ seq, agent: "a", text: `${seq}`, time: null, kind: null, requestId: null, mentions: [] });
const board = (from: number, to: number, updatedAt: number) =>
  ({ exists: true, sessionId: "s", updatedAt, members: [], messages: Array.from({ length: to - from + 1 }, (_, index) => message(from + index)), lastSeq: to, totalMessages: to }) as unknown as SwarmSnapshot;
const seqs = () => useSwarms.getState().boards.s!.messages.map((entry) => entry.seq);

/** Answers `swarm.get` when the test says so. */
function pending() {
  let answer!: (snapshot: SwarmSnapshot) => void;
  request.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  return (snapshot: SwarmSnapshot) => {
    answer(snapshot);
    return new Promise((resolve) => setTimeout(resolve));
  };
}

beforeEach(() => {
  request.mockReset();
  useSwarms.setState({ list: [{ sessionId: "s", lastSeq: 6, updatedAt: 1 } as never], boards: { s: board(5, 6, 1) }, boardErrors: {}, memberOf: {} });
});

it("keeps earlier messages that arrive while a change is read", async () => {
  const change = pending();
  swarmUpdated({ sessionId: "s", lastSeq: 7, updatedAt: 2 });
  const whole = pending();
  const loaded = loadBoard("s", 5000);
  await whole(board(1, 6, 1));
  await loaded;
  await change(board(7, 7, 2));
  expect(seqs()).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

it("keeps new messages that arrive while earlier ones are read", async () => {
  const whole = pending();
  const loaded = loadBoard("s", 5000);
  const change = pending();
  swarmUpdated({ sessionId: "s", lastSeq: 7, updatedAt: 2 });
  await change(board(7, 7, 2));
  await whole(board(1, 6, 1));
  await loaded;
  expect(seqs()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(useSwarms.getState().boards.s!.lastSeq).toBe(7);
});

it("reads a replaced board from the start", async () => {
  request.mockResolvedValueOnce(board(1, 0, 3)).mockResolvedValueOnce(board(1, 2, 3));
  swarmUpdated({ sessionId: "s", lastSeq: 2, updatedAt: 3 });
  await vi.waitFor(() => expect(seqs()).toEqual([1, 2]));
});
