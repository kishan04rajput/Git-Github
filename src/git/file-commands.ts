import { parseArguments, succeed, toOutput, type Command } from "./command-helpers";
import { continuePendingOperation } from "./history-commands";
import { isIgnored } from "./ignore";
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
import { CommandError, type FileTree, type OutputLine, type Repository } from "./types";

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
    return succeed(stageEverything(repository));
  }
  if (positionals.length === 0) {
    throw new CommandError(
      "Nothing specified, nothing added.",
      "Name a file, or use git add . to stage everything.",
    );
  }

  const ignoredPaths = positionals.filter(
    (path) => path in repository.workingTree && isIgnored(repository, path),
  );
  if (ignoredPaths.length > 0) {
    throw new CommandError(
      ["The following paths are ignored by your .gitignore file:", ...ignoredPaths].join("\n"),
      "Take them out of .gitignore if you want Git to track them.",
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

/** What `git add .` does: every change, except for ignored files. */
function stageEverything(repository: Repository): Repository {
  return {
    ...repository,
    index: Object.fromEntries(
      Object.entries(repository.workingTree).filter(([path]) => !isIgnored(repository, path)),
    ),
  };
}

export const showDiff: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--staged"],
    aliases: { "--cached": "--staged" },
  });
  const { index, workingTree } = repository;
  const [before, after] = flags.has("--staged")
    ? [getHeadTree(repository), index]
    : [index, workingTree];
  const unknownPath = positionals.find(
    (path) => path !== "." && !(path in before) && !(path in after),
  );
  if (unknownPath) {
    throw new CommandError(
      `fatal: '${unknownPath}' is not a file in this project`,
      "Name a file, or use git diff alone to see every edit.",
    );
  }

  const changedPaths = getChangedPaths(before, after).filter(
    (path) =>
      // Files that were never added are left out, exactly like in real Git.
      (flags.has("--staged") || path in index) &&
      (positionals.length === 0 || positionals.includes(".") || positionals.includes(path)),
  );
  if (
    changedPaths.length === 0 &&
    !flags.has("--staged") &&
    getFileChanges(repository).unstagedPaths.length > 0
  ) {
    return succeed(repository, "New files don't show up here until you git add them.", "hint");
  }
  return {
    repository,
    succeeded: true,
    output: changedPaths.flatMap((path) => describeEdit(path, before[path], after[path])),
  };
};

function describeEdit(
  path: string,
  before: string | undefined,
  after: string | undefined,
): OutputLine[] {
  const oldLines = before ? before.split("\n") : [];
  const newLines = after ? after.split("\n") : [];
  const shortestLength = Math.min(oldLines.length, newLines.length);
  let sameAtStart = 0;
  while (sameAtStart < shortestLength && oldLines[sameAtStart] === newLines[sameAtStart]) {
    sameAtStart += 1;
  }
  let sameAtEnd = 0;
  while (
    sameAtEnd < shortestLength - sameAtStart &&
    oldLines[oldLines.length - 1 - sameAtEnd] === newLines[newLines.length - 1 - sameAtEnd]
  ) {
    sameAtEnd += 1;
  }

  const toLines = (lines: string[], sign: string, tone: OutputLine["tone"]): OutputLine[] =>
    lines.map((line) => ({ text: `${sign}${line}`, tone }));
  return [
    ...toOutput(`diff --git a/${path} b/${path}`),
    ...toOutput(before === undefined ? "new file" : after === undefined ? "deleted file" : ""),
    ...toLines(oldLines.slice(0, sameAtStart), " ", "plain"),
    ...toLines(oldLines.slice(sameAtStart, oldLines.length - sameAtEnd), "-", "error"),
    ...toLines(newLines.slice(sameAtStart, newLines.length - sameAtEnd), "+", "success"),
    ...toLines(oldLines.slice(oldLines.length - sameAtEnd), " ", "plain"),
  ];
}

export const restoreFiles: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--staged"],
    aliases: { "-S": "--staged" },
  });
  if (positionals.length === 0) {
    throw new CommandError(
      "fatal: you must specify path(s) to restore",
      "Name a file, or use git restore . for every tracked file.",
    );
  }
  if (flags.has("--staged")) requireHeadCommitId(repository);

  const { index } = repository;
  const source = flags.has("--staged") ? getHeadTree(repository) : index;
  const knownPaths = Object.keys({ ...source, ...index });
  const paths = positionals.includes(".") ? knownPaths : positionals;
  const unknownPath = paths.find((path) => !knownPaths.includes(path));
  if (unknownPath) {
    throw new CommandError(
      `error: pathspec '${unknownPath}' did not match any file(s) known to git`,
      unknownPath in repository.workingTree
        ? "Git has no earlier version of this file, because it was never added."
        : undefined,
    );
  }
  const conflictedPath = getUnresolvedPaths(repository).find((path) => paths.includes(path));
  if (conflictedPath) {
    throw new CommandError(
      `error: path '${conflictedPath}' is unmerged`,
      "Settle the conflict first: write the version you want, then git add it.",
    );
  }

  const target = flags.has("--staged") ? "index" : "workingTree";
  const restoredTree: Record<string, string> = { ...repository[target] };
  for (const path of paths) {
    if (path in source) restoredTree[path] = source[path];
    else delete restoredTree[path];
  }
  return succeed({ ...repository, [target]: restoredTree });
};

/** Sorts every change by where it is: staged, not staged yet, or in conflict. */
export function getFileChanges(repository: Repository) {
  const { index, workingTree } = repository;
  const conflictedPaths = getUnresolvedPaths(repository);
  const isUnresolved = (path: string) => conflictedPaths.includes(path);
  return {
    conflictedPaths,
    stagedPaths: getChangedPaths(getHeadTree(repository), index).filter(
      (path) => !isUnresolved(path),
    ),
    unstagedPaths: getChangedPaths(index, workingTree).filter(
      (path) => !isUnresolved(path) && !isIgnored(repository, path),
    ),
  };
}

export const showStatus: Command = (repository) => {
  const { index, workingTree, pendingOperation } = repository;
  const headTree = getHeadTree(repository);
  const { stagedPaths, unstagedPaths, conflictedPaths } = getFileChanges(repository);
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
      getChangedPaths(repository.index, stageEverything(repository).index).length > 0;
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
  const stagedRepository = stageEverything(repository);
  if (getChangedPaths(repository.index, stagedRepository.index).length > 0) {
    return stagedRepository;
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
