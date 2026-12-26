import { createContext, useContext, useEffect } from "react";

/** Lets something opened from the settings hide them for as long as it is on screen. */
export const SettingsAside = createContext<(aside: boolean) => void>(() => undefined);

/** For what previews its changes on the app itself, which the settings would cover. */
export function useSettingsAside() {
  const setAside = useContext(SettingsAside);
  useEffect(() => {
    setAside(true);
    return () => setAside(false);
  }, [setAside]);
}
