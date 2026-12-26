import { getChangedPaths, getHeadTree } from "./repository";
import {
  CommandError,
  type CommandResult,
  type OutputLine,
  type Repository,
} from "./types";

export type Command = (repository: Repository, commandArguments: string[]) => CommandResult;

export function toOutput(text: string, tone: OutputLine["tone"] = "plain"): OutputLine[] {
  return text === "" ? [] : text.split("\n").map((line) => ({ text: line, tone }));
}

export function succeed(
  repository: Repository,
  text = "",
  tone: OutputLine["tone"] = "plain",
): CommandResult {
  return { repository, output: toOutput(text, tone), succeeded: true };
}

export interface ParsedArguments {
  flags: Set<string>;
  values: Record<string, string>;
  positionals: string[];
}

/**
 * Splits arguments into flags, flags with a value, and positionals.
 * `aliases` maps short spellings to the long flag that commands check for.
 */
export function parseArguments(
  commandArguments: string[],
  options: { flags?: string[]; valueFlags?: string[]; aliases?: Record<string, string> },
): ParsedArguments {
  const parsed: ParsedArguments = { flags: new Set(), values: {}, positionals: [] };

  for (let position = 0; position < commandArguments.length; position += 1) {
    const argument = commandArguments[position];
    if (!argument.startsWith("-") || argument === "-") {
      parsed.positionals.push(argument);
      continue;
    }

    const equalsPosition = argument.indexOf("=");
    const spelling = equalsPosition === -1 ? argument : argument.slice(0, equalsPosition);
    const flag = options.aliases?.[spelling] ?? spelling;

    if (options.valueFlags?.includes(flag)) {
      const value =
        equalsPosition === -1
          ? commandArguments[(position += 1)]
          : argument.slice(equalsPosition + 1);
      if (value === undefined) throw new CommandError(`error: '${spelling}' needs a value`);
      parsed.values[flag] = value;
    } else if (options.flags?.includes(flag)) {
      parsed.flags.add(flag);
    } else {
      throw new CommandError(
        `error: '${spelling}' isn't simulated here`,
        "It may well exist in real Git. Type help to see what works on this site.",
      );
    }
  }
  return parsed;
}

export function requireNoPendingOperation(repository: Repository): void {
  const { pendingOperation } = repository;
  if (!pendingOperation) return;
  throw new CommandError(
    `fatal: a ${pendingOperation.kind} is still in progress`,
    `Finish it with git ${pendingOperation.kind} --continue, or back out with git ${pendingOperation.kind} --abort.`,
  );
}

/** Untracked files are fine; edits to tracked files are not. */
export function requireCleanTrackedFiles(repository: Repository, action: string): void {
  const headTree = getHeadTree(repository);
  const hasStagedChanges = getChangedPaths(headTree, repository.index).length > 0;
  const hasUnstagedEdits = getChangedPaths(repository.index, repository.workingTree).some(
    (path) => path in repository.index,
  );
  if (hasStagedChanges || hasUnstagedEdits) {
    throw new CommandError(
      `error: cannot ${action}: you have uncommitted changes`,
      "Commit them first, put them aside with git stash, or throw them away with git reset --hard.",
    );
  }
}

export function requireValidName(name: string, kind: "branch" | "tag"): void {
  if (!/^[A-Za-z0-9_][\w./-]*$/.test(name) || /\.\.|\/\/|[./]$|\.lock$/.test(name) || name === "HEAD") {
    throw new CommandError(
      `fatal: '${name}' is not a valid ${kind} name`,
      "Use letters, numbers, dashes and slashes, without spaces.",
    );
  }
}
