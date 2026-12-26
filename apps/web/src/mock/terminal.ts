import { HOME, USER } from "./fixtures";

const COMMANDS = "agy, cat, clear, date, echo, git status, help, ls, pwd";

/** A stand-in for zsh that knows a handful of commands and the files of the sample projects. */
export class MockShell {
  private line = "";
  private readonly prompt: string;

  constructor(
    private readonly cwd: string,
    private readonly read: { list: (path: string) => string[]; file: (path: string) => string | null; changes: () => string },
    private readonly print: (data: string) => void,
  ) {
    const folder = cwd === HOME ? "~" : (cwd.split("/").at(-1) ?? "/");
    this.prompt = `${USER}@${USER}-macbook ${folder} % `;
  }

  start() {
    this.print(this.prompt);
  }

  write(data: string) {
    for (const char of data.replace(/\x1b\[[0-9;?]*[A-Za-z~]/g, "")) {
      if (char === "\r") {
        const output = this.run(this.line.trim());
        this.line = "";
        this.print(`\r\n${output ? `${output.trimEnd().replace(/\n/g, "\r\n")}\r\n` : ""}${this.prompt}`);
      } else if (char === "\x7f") {
        if (!this.line) continue;
        this.line = this.line.slice(0, -1);
        this.print("\b \b");
      } else if (char === "\x03") {
        this.line = "";
        this.print(`^C\r\n${this.prompt}`);
      } else if (char === "\x0c") {
        this.print(`\x1b[2J\x1b[H${this.prompt}${this.line}`);
      } else if (char >= " ") {
        this.line += char;
        this.print(char);
      }
    }
  }

  private run(line: string) {
    const [name = "", ...args] = line.split(/\s+/);
    const target = args.find((arg) => !arg.startsWith("-"));
    const path = !target ? this.cwd : target.startsWith("/") ? target : `${this.cwd}/${target.replace(/^\.\/|\/$/g, "")}`;
    switch (name) {
      case "":
        return "";
      case "pwd":
        return this.cwd;
      case "date":
        return new Date().toString();
      case "echo":
        return args.join(" ").replace(/^(["'])(.*)\1$/, "$2");
      case "ls":
        return this.read.list(path).join("  ");
      case "cat":
        return target ? (this.read.file(path) ?? `cat: ${target}: No such file or directory`) : "";
      case "clear":
        return "\x1b[2J\x1b[H";
      case "git":
        return args[0] === "status" ? this.read.changes() : `The demo only knows: ${COMMANDS}`;
      case "agy":
        return "There is no agy in this demo. In the app, this terminal is a shell on your own computer.";
      case "help":
        return `This is the demo's terminal. It knows: ${COMMANDS}`;
      default:
        return `zsh: command not found: ${name}`;
    }
  }
}
