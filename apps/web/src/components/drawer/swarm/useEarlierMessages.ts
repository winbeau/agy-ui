import { useEffect, useState } from "react";
import type { SwarmSnapshot } from "~/api/types";
import { BOARD_ALL, BOARD_PAGE, loadBoard, useSwarms } from "~/state/swarm";

/** Reads more of a board: a longer tail on request, and everything while `all` asks for it. */
export function useEarlierMessages({ sessionId, messages, totalMessages }: SwarmSnapshot, all: boolean) {
  const [loading, setLoading] = useState(false);
  const failed = useSwarms((s) => s.boardErrors[sessionId] !== undefined);
  const held = messages.length;
  const missing = totalMessages > held && held < BOARD_ALL;
  const load = (limit: number) => {
    setLoading(true);
    void loadBoard(sessionId, limit).finally(() => setLoading(false));
  };
  const fetchAll = all && missing && !loading && !failed;
  useEffect(() => {
    if (fetchAll) load(BOARD_ALL);
  });
  return { loading, missing, loadEarlier: () => load(Math.min(BOARD_ALL, Math.max(BOARD_PAGE, held * 2))) };
}
