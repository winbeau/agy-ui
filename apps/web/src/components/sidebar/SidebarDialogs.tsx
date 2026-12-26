import { ArchiveIcon, EyeOffIcon } from "lucide-react";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { RpcFailure } from "~/api/protocol";
import type { ThreadSummary } from "~/api/types";
import { useT } from "~/i18n";
import { actions, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { DeleteThreadDialog } from "../DeleteThreadDialog";
import { RenameDialog } from "../RenameDialog";
import { Button } from "../ui/button";
import { Dialog, DialogDescription, DialogPopup, DialogTitle } from "../ui/overlay";
import { archivableCount, type ProjectRef } from "./sidebarModel";

interface Dialogs {
  renameThread: (thread: ThreadSummary) => void;
  deleteThread: (thread: ThreadSummary) => void;
  archiveProject: (project: ProjectRef) => void;
  removeProject: (project: ProjectRef) => void;
}

const DialogsContext = createContext<Dialogs | null>(null);

export function useSidebarDialogs() {
  return useContext(DialogsContext)!;
}

type Asked<T> = T & { open: boolean };

/** Holds the dialogs that rows and their menus open, so a row costs none of them. */
export function SidebarDialogs({ children }: { children: ReactNode }) {
  const t = useT();
  const [renaming, setRenaming] = useState<ThreadSummary | null>(null);
  const [deleting, setDeleting] = useState<ThreadSummary | null>(null);
  const [archiving, setArchiving] = useState<Asked<{ project: ProjectRef }> | null>(null);
  const [refusal, setRefusal] = useState<Asked<{ project: ProjectRef; reason: string }> | null>(null);
  const dialogs = useMemo<Dialogs>(
    () => ({
      renameThread: setRenaming,
      deleteThread: setDeleting,
      archiveProject: (project) => setArchiving({ project, open: true }),
      removeProject: (project) => {
        const refuse = (reason: string) => setRefusal({ project, reason, open: true });
        actions
          .removeProject(project.path)
          .then((removed) => (removed ? toast.success(t("sidebar.removed", { name: project.name })) : refuse(t("sidebar.removeKept"))))
          .catch((error: unknown) => {
            if (error instanceof RpcFailure && error.code === "bad_request")
              refuse(/sessions still point at this folder/i.test(error.message) ? t("sidebar.removeKept") : error.message);
            else if (error instanceof RpcFailure && /unknown rpc method/i.test(error.message)) refuse(t("sidebar.removeUnsupported"));
            else toast.error(errorMessage(error));
          });
      },
    }),
    [t],
  );
  return (
    <DialogsContext value={dialogs}>
      {children}
      {renaming ? (
        <RenameDialog open onOpenChange={(open) => !open && setRenaming(null)} threadId={renaming.id} agentId={renaming.agentId} title={renaming.title} />
      ) : null}
      {deleting ? <DeleteThreadDialog thread={deleting} onOpenChange={(open) => !open && setDeleting(null)} /> : null}
      {archiving ? <ArchiveProjectDialog project={archiving.project} open={archiving.open} onClose={() => setArchiving({ ...archiving, open: false })} /> : null}
      {refusal ? (
        <Dialog open={refusal.open} onOpenChange={(open) => !open && setRefusal({ ...refusal, open: false })}>
          <DialogPopup className="max-w-md">
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-col gap-1 pe-8">
                <DialogTitle>{t("sidebar.removeRefusedTitle", { name: refusal.project.name })}</DialogTitle>
                <DialogDescription>{refusal.reason}</DialogDescription>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setRefusal({ ...refusal, open: false })}>
                  {t("common.cancel")}
                </Button>
                <Button
                  onClick={() => {
                    setRefusal({ ...refusal, open: false });
                    void actions.updateProject(refusal.project.path, { hidden: true });
                  }}
                >
                  <EyeOffIcon />
                  {t("sidebar.hide")}
                </Button>
              </div>
            </div>
          </DialogPopup>
        </Dialog>
      ) : null}
    </DialogsContext>
  );
}

function ArchiveDescription({ path }: { path: string }) {
  const t = useT();
  const threads = useStore((s) => s.threads);
  const count = useMemo(() => archivableCount(threads, path), [threads, path]);
  return (
    <DialogDescription>
      {count > 0 ? `${t("sidebar.archiveProjectCount", { count })} ` : ""}
      {t("sidebar.archiveProjectDescription")}
    </DialogDescription>
  );
}

function ArchiveProjectDialog({ project, open, onClose }: { project: ProjectRef; open: boolean; onClose: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const archive = async (threadIds?: string[]) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await actions.archiveProjectThreads(project.path, threadIds);
      const archived = result.archivedThreadIds ?? [];
      const failed = Object.keys(result.failures ?? {});
      if (failed.length > 0) {
        toast.error(`${t("sidebar.archiveFailed", { count: failed.length })} ${result.failures[failed[0]!]!}`, {
          label: t("common.retry"),
          onClick: () => void archive(failed),
        });
      } else if (result.archivedCount === 0) {
        toast.info(t("sidebar.archiveProjectEmpty"));
      }
      if (result.archivedCount > 0) {
        const undo = async () => {
          const { failed: kept, firstError } = await actions.setThreadsArchived(archived, false);
          if (kept.length > 0 && firstError) toast.error(firstError);
        };
        toast.success(
          t("sidebar.archiveProjectDone", { count: result.archivedCount }),
          archived.length > 0 ? { label: t("common.undo"), onClick: () => void undo() } : undefined,
        );
      }
      onClose();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogPopup className="max-w-md">
        <div className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1 pe-8">
            <DialogTitle>{t("sidebar.archiveProjectTitle", { name: project.name })}</DialogTitle>
            <ArchiveDescription path={project.path} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button disabled={busy} onClick={() => void archive()}>
              <ArchiveIcon />
              {t("thread.archive")}
            </Button>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
