import { expect, it } from "vitest";
import { type LocalCommand, localCommandOf, offeredCommands } from "./localCommands";

const local: LocalCommand[] = [
  { name: "btw", description: "", takesText: true, run: () => undefined },
  { name: "swarm", description: "", takesText: ["board"], run: () => undefined },
];
const agent = (name: string) => [{ name, description: null, inputHint: null }];

it("finds a command and its text", () => {
  expect(localCommandOf("/btw why\nthis?", [], local)).toMatchObject({ command: { name: "btw" }, text: "why\nthis?" });
  expect(localCommandOf("/btw", [], local)?.text).toBe("");
  expect(localCommandOf("/btwx", [], local)).toBeNull();
  expect(localCommandOf("say /btw", [], local)).toBeNull();
});

it("leaves text a command cannot use, and the agent's own commands, to the agent", () => {
  expect(localCommandOf("/swarm", [], local)?.command.name).toBe("swarm");
  expect(localCommandOf("/swarm board", [], local)?.text).toBe("board");
  expect(localCommandOf("/swarm build it", [], local)).toBeNull();
  expect(localCommandOf("/btw why", agent("btw"), local)).toBeNull();
  expect(offeredCommands(agent("btw"), local).map((command) => command.name)).toEqual(["btw", "swarm"]);
});
