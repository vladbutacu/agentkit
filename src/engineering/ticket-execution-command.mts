import { spawnSync } from "node:child_process";

export type CommandOptions = { cwd: string; input?: string; stdout?: number; stderr?: number };
export type CommandResult = { exitCode: number; stdout: string; stderr: string };
export type CommandRunner = (command: string[], options: CommandOptions) => CommandResult;

export const runCommand: CommandRunner = ([binary, ...args], options) => {
  if (!binary) throw new Error("Command is required");
  const result = spawnSync(binary, args, {
    cwd: options.cwd,
    input: options.input,
    stdio: ["pipe", options.stdout ?? "pipe", options.stderr ?? "pipe"],
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`Command interrupted by ${result.signal ?? "an unknown signal"}`);
  return { exitCode: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};
