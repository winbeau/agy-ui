import { beforeEach, expect, test, vi } from "vitest";
import { RpcFailure } from "~/api/protocol";
import type { AppInfo } from "~/api/types";

const request = vi.hoisted(() => vi.fn());
vi.mock("~/api/client", () => ({ connection: () => ({ request }) }));
const { installUpdate, updateProgressed, updatesReady, useUpdates } = await import("./updates");

const found = { available: true, latestVersion: "2.0.0", canAutoInstall: true, waiting: false };
const progress = (stage: string, more = {}) => updateProgressed({ stage, interface: null, downloadedBytes: 0, totalBytes: null, done: false, error: null, ...more });

beforeEach(() => {
  vi.useFakeTimers();
  request.mockReset();
  updatesReady({ remoteClient: false } as AppInfo);
});

test("looks for an update by itself, and finds one that already waits", async () => {
  request.mockResolvedValue(found);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(useUpdates.getState()).toMatchObject({ check: { latestVersion: "2.0.0" }, stage: null });
  request.mockResolvedValue({ ...found, waiting: true });
  await vi.advanceTimersByTimeAsync(6 * 3600 * 1000);
  expect(useUpdates.getState().stage).toBe("waiting");
  updatesReady({ remoteClient: false } as AppInfo);
  expect(useUpdates.getState()).toMatchObject({ check: null, stage: null });
});

test("a paired device does not look for the updates of the computer", async () => {
  vi.clearAllTimers();
  updatesReady({ remoteClient: true } as AppInfo);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(request).not.toHaveBeenCalled();
});

test("one click downloads, and a second one asks before it stops running work", async () => {
  request.mockResolvedValue({ restarting: true, openedExternal: false });
  await installUpdate();
  await installUpdate();
  expect(request).toHaveBeenCalledTimes(1);
  expect(progress("downloading", { downloadedBytes: 5, totalBytes: 10 })).toBeNull();
  expect(useUpdates.getState()).toMatchObject({ stage: "downloading", percent: 50 });
  expect(progress("waiting", { interface: "2.0.0" })).toBe("2.0.0");

  request.mockRejectedValueOnce(new RpcFailure("background_work", "busy"));
  await installUpdate();
  expect(useUpdates.getState()).toMatchObject({ stage: "waiting", confirm: true });
  await installUpdate(true);
  expect(request).toHaveBeenLastCalledWith("app.installUpdate", { force: true });
  expect(progress("restarting")).toBeNull();
  expect(useUpdates.getState()).toMatchObject({ stage: "restarting", confirm: false });
});

test("a failed update can be asked for again", async () => {
  request.mockResolvedValue({ restarting: true, openedExternal: false });
  await installUpdate();
  progress("error", { error: "No space left", done: true });
  expect(useUpdates.getState().stage).toBeNull();
  await installUpdate();
  expect(request).toHaveBeenCalledTimes(2);
});
