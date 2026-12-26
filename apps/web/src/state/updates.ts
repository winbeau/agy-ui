import { create } from "zustand";
import { connection } from "~/api/client";
import { RpcFailure } from "~/api/protocol";
import type { AppInfo, ServerEvent, UpdateCheckResult } from "~/api/types";
import { errorMessage, toast } from "./toast";

type Progress = Extract<ServerEvent, { event: "update.progress" }>["data"];
type Stage = "downloading" | "waiting" | "installing" | "restarting";

interface Updates {
  check: UpdateCheckResult | null;
  /** Where the update is that was asked for, or null while none is under way. */
  stage: Stage | null;
  percent: number | null;
  /** Work is still running; the user decides whether to stop it. */
  confirm: boolean;
}

const NOTHING: Updates = { check: null, stage: null, percent: null, confirm: false };

/** The updates of this computer's own AgyUI. Other devices and hosts update themselves. */
export const useUpdates = create<Updates>(() => NOTHING);

const FIRST_CHECK_MS = 4_000;
const CHECK_EVERY_MS = 6 * 3600 * 1000;
const CHECK_AGAIN_MS = 30 * 60 * 1000;

let timer: ReturnType<typeof setTimeout> | undefined;

const request = () => connection(null);

function schedule(delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void check().then((found) => schedule(found ? CHECK_EVERY_MS : CHECK_AGAIN_MS)), delay);
}

async function check(): Promise<boolean> {
  try {
    const found = await request().request("app.checkUpdate", {});
    const { stage } = useUpdates.getState();
    useUpdates.setState({ check: found, ...(found.waiting ? { stage: "waiting" } : stage === "waiting" ? { stage: null } : {}) });
    return true;
  } catch {
    return false;
  }
}

/** This computer's core answered, the first time or after a restart, which also ends its update. */
export function updatesReady(info: AppInfo) {
  if (info.remoteClient) return;
  useUpdates.setState(NOTHING);
  schedule(FIRST_CHECK_MS);
}

/** Returns the version of the interface the core serves from now on, when there is a new one. */
export function updateProgressed({ stage, error, downloadedBytes, totalBytes, interface: served }: Progress): string | null {
  if (error) {
    useUpdates.setState({ stage: null, percent: null });
    toast.error(error);
    return null;
  }
  useUpdates.setState({ stage: stage as Stage, percent: totalBytes ? Math.min(100, Math.floor((downloadedBytes / totalBytes) * 100)) : null });
  return stage === "waiting" ? served : null;
}

export async function installUpdate(force = false) {
  const before = useUpdates.getState().stage;
  if (before && before !== "waiting") return;
  useUpdates.setState({ confirm: false, percent: null, stage: before ?? "downloading" });
  try {
    const { restarting } = await request().request("app.installUpdate", force ? { force } : {});
    if (!restarting) useUpdates.setState({ stage: null });
  } catch (error) {
    const confirm = !force && error instanceof RpcFailure && error.code === "background_work";
    useUpdates.setState({ confirm, stage: before });
    if (!confirm) toast.error(errorMessage(error));
  }
}

export const dismissUpdate = () => useUpdates.setState({ confirm: false });
