import { parseArguments, succeed, toOutput, type Command } from "./command-helpers";
import { continuePendingOperation } from "./history-commands";
import {
  addCommit,
  getChangedPaths,
  getCurrentBranch,
  getHeadCommitId,
  getHeadTree,
  getUnresolvedPaths,
  moveHead,
  requireHeadCommitId,
} from "./repository";
import { CommandError, type FileTree, type Repository } from "./types";

export const initialize: Command = (repository) => {
  if (repository.isInitialized) {
    return succeed(repository, "Reinitialized existing Git repository in ~/gitTimeline/.git/");
  }
  return succeed(
    { ...repository, isInitialized: true },
    "Initialized empty Git repository in ~/gitTimeline/.git/",
  );
};

export function writeFile(
  repository: Repository,
  path: string,
  content: string,
): Repository {
  return { ...repository, workingTree: { ...repository.workingTree, [path]: content } };
}

export const listFiles: Command = (repository) =>
  succeed(repository, Object.keys(repository.workingTree).sort().join("  "));

export const printFile: Command = (repository, [path]) => {
  if (!path) throw new CommandError("usage: cat <file>");
  const content = repository.workingTree[path];
  if (content === undefined) throw new CommandError(`cat: ${path}: No such file or directory`);
  return succeed(repository, content);
};

export const stageFiles: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--all"],
    aliases: { "-A": "--all" },
  });
  if (flags.has("--all") || positionals.includes(".")) {
    return succeed({ ...repository, index: repository.workingTree });
  }
  if (positionals.length === 0) {
    throw new CommandError(
      "Nothing specified, nothing added.",
      "Name a file, or use git add . to stage everything.",
    );
  }

  const index: Record<string, string> = { ...repository.index };
  for (const path of positionals) {
    if (path in repository.workingTree) {
      index[path] = repository.workingTree[path];
    } else if (path in index) {
      delete index[path];
    } else {
      throw new CommandError(`fatal: pathspec '${path}' did not match any files`);
    }
  }
  return succeed({ ...repository, index });
};

export const showStatus: Command = (repository) => {
  const { index, workingTree, pendingOperation } = repository;
  const headTree = getHeadTree(repository);
  const conflictedPaths = getUnresolvedPaths(repository);
  const isUnresolved = (path: string) => conflictedPaths.includes(path);
  const currentBranch = getCurrentBranch(repository);
  const headCommitId = getHeadCommitId(repository);

  const lines = [currentBranch ? `On branch ${currentBranch}` : `HEAD detached at ${headCommitId}`];
  if (!headCommitId) lines.push("", "No commits yet");
  if (pendingOperation) {
    lines.push(
      conflictedPaths.length > 0
        ? `You are in the middle of a ${pendingOperation.kind} with conflicts.`
        : `All conflicts fixed. Run git ${pendingOperation.kind} --continue to finish.`,
    );
  }

  const stagedPaths = getChangedPaths(headTree, index).filter((path) => !isUnresolved(path));
  const unstagedPaths = getChangedPaths(index, workingTree).filter((path) => !isUnresolved(path));
  const modifiedPaths = unstagedPaths.filter((path) => path in index);
  const untrackedPaths = unstagedPaths.filter((path) => !(path in index));

  addSection(lines, "Changes to be committed:", stagedPaths, (path) =>
    describeChange(path, headTree, index),
  );
  addSection(lines, "Unmerged paths:", conflictedPaths, (path) => `both modified:   ${path}`);
  addSection(lines, "Changes not staged for commit:", modifiedPaths, (path) =>
    describeChange(path, index, workingTree),
  );
  addSection(lines, "Untracked files:", untrackedPaths, (path) => path);

  if (stagedPaths.length + unstagedPaths.length + conflictedPaths.length === 0) {
    lines.push(
      headCommitId ? "nothing to commit, working tree clean" : "",
      ...(headCommitId ? [] : ["nothing to commit (create a file, then use git add)"]),
    );
  }
  return succeed(repository, lines.join("\n"));
};

function addSection(
  lines: string[],
  heading: string,
  paths: string[],
  describe: (path: string) => string,
): void {
  if (paths.length === 0) return;
  lines.push("", heading, ...paths.map((path) => `        ${describe(path)}`));
}

function describeChange(path: string, before: FileTree, after: FileTree): string {
  if (!(path in before)) return `new file:   ${path}`;
  return path in after ? `modified:   ${path}` : `deleted:    ${path}`;
}

export const commitChanges: Command = (repository, commandArguments) => {
  const { flags, values, positionals } = parseArguments(expandCombinedFlags(commandArguments), {
    flags: ["--all", "--amend", "--no-edit", "--allow-empty"],
    valueFlags: ["--message"],
    aliases: { "-m": "--message", "-a": "--all" },
  });
  if (positionals.length > 0) {
    throw new CommandError(
      `error: pathspec '${positionals[0]}' did not match any files`,
      'Wrap the whole message in quotes, like git commit -m "Light the lamp".',
    );
  }
  if (repository.pendingOperation) {
    if (flags.has("--amend")) {
      throw new CommandError(
        `fatal: You are in the middle of a ${repository.pendingOperation.kind} -- cannot amend.`,
      );
    }
    const stagedRepository = flags.has("--all") ? stageTrackedFiles(repository) : repository;
    return continuePendingOperation(stagedRepository, values["--message"]);
  }
  if (flags.has("--amend")) {
    return amendCommit(
      flags.has("--all") ? stageTrackedFiles(repository) : repository,
      values["--message"],
    );
  }

  const message = values["--message"]?.trim();
  if (!message) {
    throw new CommandError(
      "Aborting commit due to empty commit message.",
      'Describe the change with -m, like git commit -m "Light the lamp".',
    );
  }

  let preparedRepository = flags.has("--all") ? stageTrackedFiles(repository) : repository;
  const hasStagedChanges = () =>
    getChangedPaths(getHeadTree(preparedRepository), preparedRepository.index).length > 0;

  if (!hasStagedChanges() && repository.stagesChangesAutomatically) {
    preparedRepository = stageInventedChange(preparedRepository, message);
  }
  if (!hasStagedChanges() && !flags.has("--allow-empty")) {
    const hasUnstagedChanges =
      getChangedPaths(repository.index, repository.workingTree).length > 0;
    throw new CommandError(
      hasUnstagedChanges
        ? "no changes added to commit"
        : "nothing to commit, working tree clean",
      hasUnstagedChanges
        ? "Stage your changes first with git add ."
        : 'Change a file first, like echo "Hello" > story.txt',
    );
  }

  const parentId = getHeadCommitId(preparedRepository);
  const changeCount = getChangedPaths(
    getHeadTree(preparedRepository),
    preparedRepository.index,
  ).length;
  const { repository: committedRepository, commitId } = addCommit(preparedRepository, {
    parents: parentId ? [parentId] : [],
    message,
    tree: preparedRepository.index,
    bornOn: getCurrentBranch(preparedRepository) ?? "HEAD",
  });

  return succeed(
    moveHead(committedRepository, commitId, `commit${parentId ? "" : " (initial)"}: ${message}`),
    [
      `[${describeHead(preparedRepository)}${parentId ? "" : " (root-commit)"} ${commitId}] ${message}`,
      ` ${changeCount} ${changeCount === 1 ? "file" : "files"} changed`,
    ].join("\n"),
    "success",
  );
};

/** Lets people write `-am "message"`, the most common shorthand. */
function expandCombinedFlags(commandArguments: string[]): string[] {
  return commandArguments.flatMap((argument) => (argument === "-am" ? ["-a", "-m"] : [argument]));
}

function describeHead(repository: Repository): string {
  return getCurrentBranch(repository) ?? "detached HEAD";
}

function stageTrackedFiles(repository: Repository): Repository {
  const index: Record<string, string> = {};
  for (const path of Object.keys(repository.index)) {
    if (path in repository.workingTree) index[path] = repository.workingTree[path];
  }
  return { ...repository, index };
}

/** Uses the person's own edits when there are any, otherwise makes up a file. */
function stageInventedChange(repository: Repository, message: string): Repository {
  if (getChangedPaths(repository.index, repository.workingTree).length > 0) {
    return { ...repository, index: repository.workingTree };
  }
  const path = `moment-${repository.sequence + 1}.txt`;
  return {
    ...repository,
    workingTree: { ...repository.workingTree, [path]: message },
    index: { ...repository.index, [path]: message },
  };
}

function amendCommit(repository: Repository, newMessage: string | undefined) {
  const replacedCommit = repository.commits[requireHeadCommitId(repository)];
  const message = newMessage?.trim() || replacedCommit.message;
  const { repository: committedRepository, commitId } = addCommit(repository, {
    parents: replacedCommit.parents,
    message,
    tree: repository.index,
    bornOn: replacedCommit.bornOn,
  });
  return {
    ...succeed(moveHead(committedRepository, commitId, `commit (amend): ${message}`)),
    output: [
      ...toOutput(`[${describeHead(repository)} ${commitId}] ${message}`, "success"),
      ...toOutput(`${replacedCommit.id} was replaced, not edited. It is in the void now.`, "hint"),
    ],
  };
}
