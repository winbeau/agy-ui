import { useEffect } from "react";
import { client } from "~/api/client";
import { actions, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";

export function useSettings() {
  const settings = useStore((s) => s.settings);
  useEffect(() => {
    client()
      .request("settings.get", {})
      .then(actions.setSettings)
      .catch((error) => toast.error(errorMessage(error)));
  }, []);
  const update = async (patch: unknown) => {
    try {
      const next = await client().request("settings.update", { patch: patch as never });
      actions.setSettings(next);
      return next;
    } catch (error) {
      toast.error(errorMessage(error));
      return null;
    }
  };
  return { settings, update };
}
