import { createRepository } from "@/git/repository";
import { runCommand } from "@/git/run-command";
import type { Repository } from "@/git/types";

/** Runs commands in order and fails loudly when one of them is refused. */
export function runAll(repository: Repository, commands: string[]): Repository {
  return commands.reduce((current, command) => {
    const result = runCommand(current, command);
    if (!result.succeeded) {
      throw new Error(`${command}: ${result.output.map(({ text }) => text).join(" / ")}`);
    }
    return result.repository;
  }, repository);
}

export function startStory(commands: string[] = []): Repository {
  return runAll(
    createRepository({ isInitialized: true, stagesChangesAutomatically: true }),
    commands,
  );
}

export function readOutput(repository: Repository, command: string): string {
  return runCommand(repository, command)
    .output.map(({ text }) => text)
    .join("\n");
}
