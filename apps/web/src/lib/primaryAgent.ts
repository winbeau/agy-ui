/** AgyUI is a client for the Antigravity CLI only. The core may know other agents; the UI never shows them. */
export const PRIMARY_AGENT = "antigravity";

export function isShownAgent(agentId: string) {
  return agentId === PRIMARY_AGENT;
}

export function primaryThreadId(sessionId: string) {
  return `${PRIMARY_AGENT}:${sessionId}`;
}

/** The Antigravity conversation behind a thread, or null for a thread of another agent. */
export function primarySessionId(threadId: string) {
  return threadId.startsWith(`${PRIMARY_AGENT}:`) ? threadId.slice(PRIMARY_AGENT.length + 1) : null;
}
