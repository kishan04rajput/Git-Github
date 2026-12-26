import {
  parseArguments,
  requireCleanTrackedFiles,
  requireNoPendingOperation,
  requireValidName,
  succeed,
  toOutput,
  type Command,
} from "./command-helpers";
import {
  addCommit,
  checkOutTree,
  findMergeBase,
  getAncestors,
  getChangedPaths,
  getCommitsMissingFrom,
  getCurrentBranch,
  getHeadCommitId,
  getHeadTree,
  getUnresolvedPaths,
  isAncestor,
  mergeTrees,
  moveHead,
  requireHeadCommitId,
  requireRevision,
  sortByAge,
} from "./repository";
import {
  CommandError,
  type CommandResult,
  type Head,
  type PendingOperation,
  type Repository,
} from "./types";

/* ---------------------------------------------------------------- looking */

export const showLog: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--oneline", "--all", "--graph"],
  });
  const startIds = flags.has("--all")
    ? [requireHeadCommitId(repository), ...Object.values(repository.branches)]
    : [
        positionals[0]
          ? requireRevision(repository, positionals[0])
          : requireHeadCommitId(repository),
      ];
  const reachableIds = new Set(
    startIds.flatMap((commitId) => [...getAncestors(repository.commits, commitId)]),
  );

  const lines = sortByAge(repository.commits, [...reachableIds])
    .reverse()
    .flatMap((commitId) => {
      const names = describeNames(repository, commitId);
      const { message } = repository.commits[commitId];
      return flags.has("--oneline")
        ? [`${commitId}${names} ${message}`]
        : [`commit ${commitId}${names}`, `    ${message}`, ""];
    });
  return succeed(repository, lines.join("\n").trimEnd());
};

function describeNames(repository: Repository, commitId: string): string {
  const currentBranch = getCurrentBranch(repository);
  const names: string[] = [];
  if (getHeadCommitId(repository) === commitId) {
    names.push(currentBranch ? `HEAD -> ${currentBranch}` : "HEAD");
  }
  for (const [name, target] of Object.entries(repository.branches)) {
    if (target === commitId && name !== currentBranch) names.push(name);
  }
  for (const [name, target] of Object.entries(repository.remoteTracking)) {
    if (target === commitId) names.push(name);
  }
  for (const [name, target] of Object.entries(repository.tags)) {
    if (target === commitId) names.push(`tag: ${name}`);
  }
  return names.length > 0 ? ` (${names.join(", ")})` : "";
}

export const showReflog: Command = (repository) =>
  succeed(
    repository,
    repository.reflog
      .map(({ commitId, description }, position) => `${commitId} HEAD@{${position}}: ${description}`)
      .join("\n"),
  );

/* --------------------------------------------------------------- branches */

export const manageBranches: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--delete", "--force-delete", "--all"],
    aliases: { "-d": "--delete", "-D": "--force-delete", "-a": "--all" },
  });

  if (flags.has("--delete") || flags.has("--force-delete")) {
    if (positionals.length === 0) throw new CommandError("fatal: branch name required");
    return deleteBranch(repository, positionals[0], flags.has("--force-delete"));
  }
  if (positionals.length > 0) {
    const [name, startPoint] = positionals;
    return succeed(createBranch(repository, name, startPoint));
  }

  const currentBranch = getCurrentBranch(repository);
  const lines = Object.keys(repository.branches)
    .sort()
    .map((name) => `${name === currentBranch ? "*" : " "} ${name}`);
  if (!currentBranch) lines.unshift(`* (HEAD detached at ${getHeadCommitId(repository)})`);
  if (flags.has("--all")) {
    lines.push(...Object.keys(repository.remoteTracking).map((name) => `  remotes/${name}`));
  }
  return succeed(repository, lines.join("\n"));
};

function createBranch(repository: Repository, name: string, startPoint?: string): Repository {
  requireValidName(name, "branch");
  if (name in repository.branches) {
    throw new CommandError(`fatal: a branch named '${name}' already exists`);
  }
  const commitId = startPoint
    ? requireRevision(repository, startPoint)
    : requireHeadCommitId(repository);
  return { ...repository, branches: { ...repository.branches, [name]: commitId } };
}

function deleteBranch(repository: Repository, name: string, isForced: boolean): CommandResult {
  const commitId = repository.branches[name];
  if (!commitId) throw new CommandError(`error: branch '${name}' not found`);
  if (name === getCurrentBranch(repository)) {
    throw new CommandError(
      `error: cannot delete branch '${name}' while you are standing on it`,
      "Switch to another branch first.",
    );
  }
  if (!isForced && !isAncestor(repository.commits, commitId, requireHeadCommitId(repository))) {
    throw new CommandError(
      `error: the branch '${name}' is not fully merged`,
      `Deleting it would drop commits into the void. If you mean it, use git branch -D ${name}.`,
    );
  }
  const branches = { ...repository.branches };
  delete branches[name];
  return succeed(
    {
      ...repository,
      branches,
      upstreamBranches: repository.upstreamBranches.filter((branch) => branch !== name),
    },
    `Deleted branch ${name} (was ${commitId}).`,
  );
}

export const manageTags: Command = (repository, commandArguments) => {
  const { positionals } = parseArguments(commandArguments, {});
  if (positionals.length === 0) {
    return succeed(repository, Object.keys(repository.tags).sort().join("\n"));
  }
  const [name, revision] = positionals;
  requireValidName(name, "tag");
  if (name in repository.tags) throw new CommandError(`fatal: tag '${name}' already exists`);
  const commitId = revision
    ? requireRevision(repository, revision)
    : requireHeadCommitId(repository);
  return succeed({ ...repository, tags: { ...repository.tags, [name]: commitId } });
};

export const switchBranch: Command = (repository, commandArguments) => {
  requireNoPendingOperation(repository);
  const { flags, values, positionals } = parseArguments(commandArguments, {
    flags: ["--detach"],
    valueFlags: ["--create"],
    aliases: { "-c": "--create", "-d": "--detach" },
  });

  if (values["--create"]) {
    const name = values["--create"];
    return switchTo(createBranch(repository, name, positionals[0]), { kind: "branch", name }, true);
  }
  if (flags.has("--detach")) {
    return switchTo(repository, {
      kind: "detached",
      commitId: requireRevision(repository, positionals[0] ?? "HEAD"),
    });
  }
  if (!positionals[0]) throw new CommandError("fatal: missing branch or commit argument");

  const name = positionals[0] === "-" ? repository.previousBranch : positionals[0];
  if (name && name in repository.branches) {
    return switchTo(repository, { kind: "branch", name });
  }
  if (name && `origin/${name}` in repository.remoteTracking) {
    const trackingRepository = createBranch(repository, name, `origin/${name}`);
    return switchTo(
      { ...trackingRepository, upstreamBranches: [...repository.upstreamBranches, name] },
      { kind: "branch", name },
      true,
    );
  }
  if (name && /^[0-9a-f]{4,}$|^HEAD/.test(name)) {
    throw new CommandError(
      `fatal: a branch is expected, got commit '${name}'`,
      `To visit a commit without a branch, use git switch --detach ${name}.`,
    );
  }
  throw new CommandError(
    `fatal: invalid reference: ${positionals[0]}`,
    `To create that branch, use git switch -c ${positionals[0]}.`,
  );
};

export const checkOut: Command = (repository, commandArguments) => {
  const { values, positionals } = parseArguments(commandArguments, { valueFlags: ["-b"] });
  if (values["-b"]) return switchBranch(repository, ["-c", values["-b"], ...positionals]);

  const target = positionals[0];
  if (!target) throw new CommandError("fatal: name a branch or commit to check out");
  const isBranch =
    target === "-" ||
    target in repository.branches ||
    `origin/${target}` in repository.remoteTracking;
  return switchBranch(repository, isBranch ? [target] : ["--detach", target]);
};

function switchTo(repository: Repository, target: Head, isNewBranch = false): CommandResult {
  const currentBranch = getCurrentBranch(repository);
  if (target.kind === "branch" && target.name === currentBranch) {
    return succeed(repository, `Already on '${target.name}'`);
  }

  const targetId = target.kind === "branch" ? repository.branches[target.name] : target.commitId;
  const headTree = getHeadTree(repository);
  const targetTree = repository.commits[targetId].tree;
  const uncommittedPaths = [
    ...new Set([
      ...getChangedPaths(headTree, repository.index),
      ...getChangedPaths(repository.index, repository.workingTree),
    ]),
  ];
  const blockedPath = uncommittedPaths.find((path) => headTree[path] !== targetTree[path]);
  if (blockedPath) {
    throw new CommandError(
      `error: your changes to '${blockedPath}' would be overwritten by switching`,
      blockedPath in repository.index
        ? "Commit them first, or put them aside with git stash."
        : "Commit them first, then switch.",
    );
  }

  // Uncommitted edits travel with you, exactly like in real Git.
  const carryEdits = (editedTree: Repository["index"]) => {
    const carriedTree: Record<string, string> = { ...targetTree };
    for (const path of uncommittedPaths) {
      if (path in editedTree) carriedTree[path] = editedTree[path];
      else delete carriedTree[path];
    }
    return carriedTree;
  };

  const origin = currentBranch ?? getHeadCommitId(repository);
  const destination = target.kind === "branch" ? target.name : targetId;
  const switchedRepository: Repository = {
    ...repository,
    head: target,
    previousBranch: currentBranch ?? repository.previousBranch,
    index: carryEdits(repository.index),
    workingTree: carryEdits(repository.workingTree),
    reflog: [
      { commitId: targetId, description: `checkout: moving from ${origin} to ${destination}` },
      ...repository.reflog,
    ],
  };

  if (target.kind === "detached") {
    return {
      ...succeed(switchedRepository, `HEAD is now at ${targetId} ${repository.commits[targetId].message}`),
      output: [
        ...toOutput(`HEAD is now at ${targetId} ${repository.commits[targetId].message}`),
        ...toOutput("You are visiting a commit without a branch. Create one to keep new work.", "hint"),
      ],
    };
  }
  return succeed(
    switchedRepository,
    `Switched to ${isNewBranch ? "a new branch" : "branch"} '${target.name}'`,
  );
}

/* ---------------------------------------------------------------- merging */

export const merge: Command = (repository, commandArguments) => {
  const { flags, values, positionals } = parseArguments(commandArguments, {
    flags: ["--no-ff", "--ff-only", "--continue", "--abort", "--no-edit"],
    valueFlags: ["--message"],
    aliases: { "-m": "--message" },
  });
  if (flags.has("--abort")) return abortPendingOperation(repository, "merge");
  if (flags.has("--continue")) return continueOperationOfKind(repository, "merge");
  requireNoPendingOperation(repository);
  if (!positionals[0]) {
    throw new CommandError("fatal: name the branch you want to merge into this one");
  }
  return mergeRevision(repository, positionals[0], {
    allowsFastForward: !flags.has("--no-ff"),
    requiresFastForward: flags.has("--ff-only"),
    message: values["--message"],
  });
};

export function mergeRevision(
  repository: Repository,
  revision: string,
  options: { allowsFastForward: boolean; requiresFastForward?: boolean; message?: string },
): CommandResult {
  requireCleanTrackedFiles(repository, "merge");
  const headCommitId = requireHeadCommitId(repository);
  const incomingId = requireRevision(repository, revision);
  const { commits } = repository;

  if (isAncestor(commits, incomingId, headCommitId)) {
    return succeed(repository, "Already up to date.");
  }

  const incomingTree = commits[incomingId].tree;
  const canFastForward = isAncestor(commits, headCommitId, incomingId);
  if (options.requiresFastForward && !canFastForward) {
    throw new CommandError("fatal: Not possible to fast-forward, aborting.");
  }
  if (options.allowsFastForward && canFastForward) {
    return succeed(
      moveHead(
        checkOutTree(repository, incomingTree),
        incomingId,
        `merge ${revision}: Fast-forward`,
      ),
      `Updating ${headCommitId}..${incomingId}\nFast-forward`,
      "success",
    );
  }

  const currentBranch = getCurrentBranch(repository);
  const message =
    options.message ??
    `Merge branch '${revision}'${currentBranch && currentBranch !== "main" ? ` into ${currentBranch}` : ""}`;
  const mergeBaseId = findMergeBase(commits, headCommitId, incomingId);
  const { tree, conflictedPaths } = mergeTrees(
    mergeBaseId ? commits[mergeBaseId].tree : {},
    getHeadTree(repository),
    incomingTree,
    { ours: "HEAD", theirs: revision },
  );

  if (conflictedPaths.length > 0) {
    return stopForConflict(checkOutTree(repository, tree), {
      kind: "merge",
      message,
      incomingCommitId: incomingId,
      conflictedPaths,
      remainingCommitIds: [],
      originalHead: repository.head,
      originalCommitId: headCommitId,
    });
  }

  const { repository: mergedRepository, commitId } = addCommit(repository, {
    parents: [headCommitId, incomingId],
    message,
    tree,
    bornOn: currentBranch ?? "HEAD",
  });
  return succeed(
    moveHead(checkOutTree(mergedRepository, tree), commitId, `merge ${revision}: Merge made`),
    `Merge made by the 'ort' strategy.\n[${currentBranch ?? "detached HEAD"} ${commitId}] ${message}`,
    "success",
  );
}

/* ------------------------------------------------- replaying commits */

export const rebase: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--continue", "--abort", "--interactive"],
    aliases: { "-i": "--interactive" },
  });
  if (flags.has("--abort")) return abortPendingOperation(repository, "rebase");
  if (flags.has("--continue")) return continueOperationOfKind(repository, "rebase");
  if (flags.has("--interactive")) {
    throw new CommandError("Interactive rebase isn't simulated here yet.");
  }
  if (!positionals[0]) throw new CommandError("fatal: name the branch to rebase onto");
  return rebaseOnto(repository, positionals[0]);
};

export function rebaseOnto(repository: Repository, revision: string): CommandResult {
  requireNoPendingOperation(repository);
  requireCleanTrackedFiles(repository, "rebase");
  const { commits } = repository;
  const headCommitId = requireHeadCommitId(repository);
  const targetId = requireRevision(repository, revision);
  const currentBranch = getCurrentBranch(repository);

  if (isAncestor(commits, targetId, headCommitId)) {
    return succeed(repository, `Current branch ${currentBranch ?? "HEAD"} is up to date.`);
  }

  // Merge commits are dropped, which is what plain `git rebase` does.
  const commitIdsToReplay = getCommitsMissingFrom(commits, targetId, headCommitId).filter(
    (commitId) => commits[commitId].parents.length < 2,
  );
  const startedRepository = moveHead(
    {
      ...checkOutTree(repository, commits[targetId].tree),
      head: { kind: "detached", commitId: targetId },
    },
    targetId,
    `rebase (start): checkout ${revision}`,
  );
  return replayCommits(startedRepository, {
    kind: "rebase",
    commitIds: commitIdsToReplay,
    originalHead: repository.head,
    originalCommitId: headCommitId,
  });
}

export const cherryPick: Command = (repository, commandArguments) =>
  replayNamedCommits(repository, commandArguments, "cherry-pick");

export const revert: Command = (repository, commandArguments) =>
  replayNamedCommits(repository, commandArguments, "revert");

function replayNamedCommits(
  repository: Repository,
  commandArguments: string[],
  kind: "cherry-pick" | "revert",
): CommandResult {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--continue", "--abort", "--no-edit"],
  });
  if (flags.has("--abort")) return abortPendingOperation(repository, kind);
  if (flags.has("--continue")) return continueOperationOfKind(repository, kind);
  requireNoPendingOperation(repository);
  requireCleanTrackedFiles(repository, kind);
  if (positionals.length === 0) {
    throw new CommandError(
      `fatal: name the commit to ${kind}`,
      "Click a commit on the timeline to insert its hash.",
    );
  }

  const commitIds = positionals.map((revision) => requireRevision(repository, revision));
  const mergeCommitId = commitIds.find(
    (commitId) => repository.commits[commitId].parents.length > 1,
  );
  if (mergeCommitId) {
    throw new CommandError(
      `error: commit ${mergeCommitId} is a merge`,
      `Real Git needs -m to know which parent to follow. Pick a regular commit here.`,
    );
  }
  return replayCommits(repository, {
    kind,
    commitIds,
    originalHead: repository.head,
    originalCommitId: requireHeadCommitId(repository),
  });
}

interface ReplayPlan {
  kind: "rebase" | "cherry-pick" | "revert";
  commitIds: string[];
  originalHead: Head;
  originalCommitId: string;
}

/** Re-applies the change of each commit on top of HEAD, one after another. */
function replayCommits(startRepository: Repository, plan: ReplayPlan): CommandResult {
  let repository = startRepository;
  const createdLines: string[] = [];

  for (const [position, sourceId] of plan.commitIds.entries()) {
    const source = repository.commits[sourceId];
    const parentTree = source.parents[0] ? repository.commits[source.parents[0]].tree : {};
    const headTree = getHeadTree(repository);
    const [base, incoming] =
      plan.kind === "revert" ? [source.tree, parentTree] : [parentTree, source.tree];
    const { tree, conflictedPaths } = mergeTrees(base, headTree, incoming, {
      ours: "HEAD",
      theirs: `${sourceId} (${source.message})`,
    });
    const message = plan.kind === "revert" ? `Revert "${source.message}"` : source.message;

    if (conflictedPaths.length > 0) {
      return stopForConflict(checkOutTree(repository, tree), {
        kind: plan.kind,
        message,
        incomingCommitId: sourceId,
        conflictedPaths,
        remainingCommitIds: plan.commitIds.slice(position + 1),
        originalHead: plan.originalHead,
        originalCommitId: plan.originalCommitId,
      });
    }
    if (getChangedPaths(headTree, tree).length === 0) {
      if (plan.kind === "rebase") continue;
      throw new CommandError(
        `Nothing to do: the change from ${sourceId} is ${plan.kind === "revert" ? "already gone" : "already here"}.`,
      );
    }

    repository = recordReplayedCommit(repository, plan, message, tree);
    createdLines.push(`${sourceId} became ${getHeadCommitId(repository)}  ${message}`);
  }
  return finishReplay(repository, plan, createdLines);
}

function recordReplayedCommit(
  repository: Repository,
  plan: Pick<ReplayPlan, "kind" | "originalHead">,
  message: string,
  tree: Repository["index"],
): Repository {
  const { repository: committedRepository, commitId } = addCommit(repository, {
    parents: [requireHeadCommitId(repository)],
    message,
    tree,
    bornOn: plan.originalHead.kind === "branch" ? plan.originalHead.name : "HEAD",
  });
  return moveHead(
    checkOutTree(committedRepository, tree),
    commitId,
    `${plan.kind === "rebase" ? "rebase (pick)" : plan.kind}: ${message}`,
  );
}

function finishReplay(
  repository: Repository,
  plan: Pick<ReplayPlan, "kind" | "originalHead">,
  createdLines: string[],
): CommandResult {
  if (plan.kind !== "rebase" || plan.originalHead.kind === "detached") {
    return succeed(repository, createdLines.join("\n"), "success");
  }
  const { name } = plan.originalHead;
  return succeed(
    moveHead(
      { ...repository, head: plan.originalHead },
      requireHeadCommitId(repository),
      `rebase (finish): returning to refs/heads/${name}`,
    ),
    [...createdLines, `Successfully rebased and updated refs/heads/${name}.`].join("\n"),
    "success",
  );
}

/* ------------------------------------------------------------- conflicts */

function stopForConflict(repository: Repository, operation: PendingOperation): CommandResult {
  return {
    repository: { ...repository, pendingOperation: operation },
    succeeded: false,
    output: [
      ...operation.conflictedPaths.flatMap((path) =>
        toOutput(`CONFLICT (content): Merge conflict in ${path}`, "error"),
      ),
      ...toOutput(
        operation.kind === "merge"
          ? "Automatic merge failed; fix conflicts and then commit the result."
          : `error: could not apply ${operation.incomingCommitId}`,
        "error",
      ),
      ...toOutput(
        `Read the file with cat, write the version you want, git add it, then git ${operation.kind} --continue.`,
        "hint",
      ),
    ],
  };
}

function continueOperationOfKind(
  repository: Repository,
  kind: PendingOperation["kind"],
): CommandResult {
  if (repository.pendingOperation?.kind !== kind) {
    throw new CommandError(`fatal: there is no ${kind} in progress`);
  }
  return continuePendingOperation(repository);
}

export function continuePendingOperation(
  repository: Repository,
  customMessage?: string,
): CommandResult {
  const operation = repository.pendingOperation;
  if (!operation) throw new CommandError("fatal: there is nothing to continue");

  const unresolvedPaths = getUnresolvedPaths(repository);
  if (unresolvedPaths.length > 0) {
    throw new CommandError(
      `error: ${unresolvedPaths.join(", ")} still has conflicts`,
      `Write the version you want, then git add ${unresolvedPaths[0]}.`,
    );
  }

  const message = customMessage?.trim() || operation.message;
  const settledRepository: Repository = { ...repository, pendingOperation: null };
  const tree = repository.index;

  if (operation.kind === "merge") {
    const { repository: mergedRepository, commitId } = addCommit(settledRepository, {
      parents: [operation.originalCommitId, operation.incomingCommitId],
      message,
      tree,
      bornOn: getCurrentBranch(repository) ?? "HEAD",
    });
    return succeed(
      moveHead(mergedRepository, commitId, `commit (merge): ${message}`),
      `[${getCurrentBranch(repository) ?? "detached HEAD"} ${commitId}] ${message}`,
      "success",
    );
  }

  const plan: ReplayPlan = {
    kind: operation.kind,
    commitIds: operation.remainingCommitIds,
    originalHead: operation.originalHead,
    originalCommitId: operation.originalCommitId,
  };
  const hasChanges = getChangedPaths(getHeadTree(repository), tree).length > 0;
  return replayCommits(
    hasChanges ? recordReplayedCommit(settledRepository, plan, message, tree) : settledRepository,
    plan,
  );
}

function abortPendingOperation(
  repository: Repository,
  kind: PendingOperation["kind"],
): CommandResult {
  const operation = repository.pendingOperation;
  if (operation?.kind !== kind) {
    throw new CommandError(`fatal: there is no ${kind} to abort`);
  }
  const restoredRepository = moveHead(
    {
      ...checkOutTree(repository, repository.commits[operation.originalCommitId].tree),
      head: operation.originalHead,
      pendingOperation: null,
    },
    operation.originalCommitId,
    `${kind} (abort): returning to ${operation.originalCommitId}`,
  );
  return succeed(restoredRepository, `The ${kind} was called off. Everything is back as it was.`);
}

/* --------------------------------------------------------------- resetting */

export const reset: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--soft", "--mixed", "--hard"],
  });
  const targetId = requireRevision(repository, positionals[0] ?? "HEAD");
  const target = repository.commits[targetId];
  // A merge can be reset away; a half-finished replay has to be aborted instead.
  if (flags.has("--soft") || repository.pendingOperation?.kind === "rebase") {
    requireNoPendingOperation(repository);
  }

  const movedRepository = moveHead(
    { ...repository, pendingOperation: null },
    targetId,
    `reset: moving to ${positionals[0] ?? "HEAD"}`,
  );
  if (flags.has("--hard")) {
    return succeed(
      checkOutTree(movedRepository, target.tree),
      `HEAD is now at ${targetId} ${target.message}`,
    );
  }
  if (flags.has("--soft")) return succeed(movedRepository);

  const unstagedPaths = getChangedPaths(target.tree, repository.workingTree);
  return succeed(
    { ...movedRepository, index: target.tree },
    unstagedPaths.length > 0
      ? ["Unstaged changes after reset:", ...unstagedPaths].join("\n")
      : "",
  );
};
