import { createContext, useContext } from "react";

/** The working directory of the thread being rendered, for showing paths relative to it. */
export const ThreadCwdContext = createContext<string | null>(null);

export const useThreadCwd = () => useContext(ThreadCwdContext);

/** Nothing observes a call that outlived its turn once its session is gone, so one still marked in
 * progress at or before this ordinal has an unknown outcome. */
export const UnobservedCallsContext = createContext(-1);

export const useUnobservedBefore = () => useContext(UnobservedCallsContext);

export interface Mentions {
  names: ReadonlySet<string>;
  onSelect?: (name: string) => void;
}

/** Names that Markdown below this point shows as mentions, such as the members of a swarm. */
export const MentionsContext = createContext<Mentions | null>(null);

/** The minute the timeline shows relative times against; one clock ticks for all of its rows. */
export const NowContext = createContext(0);

export const useTimelineNow = () => useContext(NowContext);
