import { createRepository } from "@/git/repository";
import { runCommand } from "@/git/run-command";
import type { Repository } from "@/git/types";

/** Builds a starting point by running commands. Commits without edits get a made-up file. */
export function prepareRepository(commands: string[]): Repository {
  return commands.reduce(
    (repository, command) => runCommand(repository, command).repository,
    createRepository({ isInitialized: true, stagesChangesAutomatically: true }),
  );
}

export function findCommitId(repository: Repository, message: string): string {
  return Object.values(repository.commits).find((commit) => commit.message === message)!.id;
}
