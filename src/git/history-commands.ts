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
  createMessageText,
  createTodoText,
  foldsIntoPrevious,
  parseMessage,
  parseTodoList,
} from "./editor-text";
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
  getSubject,
  getUnresolvedPaths,
  isAncestor,
  mergeTrees,
  moveHead,
  replaceHeadCommit,
  requireHeadCommitId,
  requireRevision,
  sortByAge,
} from "./repository";
import {
  CommandError,
  type CommandResult,
  type Head,
  type OpenEditor,
  type PendingOperation,
  type ReplayStep,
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
        ? [`${commitId}${names} ${getSubject(message)}`]
        : [`commit ${commitId}${names}`, ...message.split("\n").map((line) => `    ${line}`), ""];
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
      ...succeed(switchedRepository),
      output: [
        ...toOutput(`HEAD is now at ${targetId} ${getSubject(repository.commits[targetId].message)}`),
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
      unfinishedSteps: [],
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
  if (flags.has("--interactive")) return openTodoList(repository, positionals[0]);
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

  const commitIdsToReplay = getCommitsToReplay(repository, targetId, headCommitId);
  return startRebase(repository, { targetId, revision, steps: commitIdsToReplay.map(toPick) });
}

/** Rebases move HEAD to the new base first, and their branch only once they are done. */
function startRebase(
  repository: Repository,
  { targetId, revision, steps }: { targetId: string; revision: string; steps: ReplayStep[] },
): CommandResult {
  const startedRepository = moveHead(
    {
      ...checkOutTree(repository, repository.commits[targetId].tree),
      head: { kind: "detached", commitId: targetId },
    },
    targetId,
    `rebase (start): checkout ${revision}`,
  );
  return replaySteps(startedRepository, {
    kind: "rebase",
    steps,
    originalHead: repository.head,
    originalCommitId: requireHeadCommitId(repository),
    foldedMessage: null,
    createdLines: [],
  });
}

function openTodoList(repository: Repository, revision: string | undefined): CommandResult {
  if (!revision) {
    throw new CommandError(
      "fatal: say after which commit the list should start",
      "For your last three commits, use git rebase -i HEAD~3.",
    );
  }
  requireNoPendingOperation(repository);
  requireCleanTrackedFiles(repository, "rebase");
  const commitIds = getCommitsToReplay(
    repository,
    requireRevision(repository, revision),
    requireHeadCommitId(repository),
  );
  if (commitIds.length === 0) {
    return succeed(repository, `There are no commits after ${revision}, so there is nothing to list.`);
  }
  return succeed(
    {
      ...repository,
      editor: { file: "git-rebase-todo", text: createTodoText(repository, commitIds), revision },
    },
    WAITING_FOR_EDITOR,
  );
}

const WAITING_FOR_EDITOR = "hint: Waiting for your editor to close the file...";

/** Git goes on with what the person saved. If it can't, the editor stays open. */
export function saveEditor(repository: Repository, editor: OpenEditor, text: string): CommandResult {
  const closedRepository: Repository = { ...repository, editor: null };
  if (editor.file === "COMMIT_EDITMSG") {
    const message = parseMessage(text);
    return replaceCommitOfStep(
      { ...closedRepository, pendingOperation: null },
      resumePlan("rebase", repository.pendingOperation!),
      message,
    );
  }

  const steps = parseTodoList(repository, text);
  if (!steps) {
    return {
      repository: closedRepository,
      succeeded: false,
      output: toOutput("error: nothing to do", "error"),
    };
  }
  // Commits at the start of the list that stay as they are don't need a copy.
  let targetId = requireRevision(repository, editor.revision);
  let keptCount = 0;
  for (const { action, commitId } of steps) {
    if (action !== "pick" || repository.commits[commitId].parents[0] !== targetId) break;
    targetId = commitId;
    keptCount += 1;
  }
  return startRebase(closedRepository, {
    targetId,
    revision: editor.revision,
    steps: steps.slice(keptCount),
  });
}

/** Merge commits are dropped, which is what plain `git rebase` does. */
function getCommitsToReplay({ commits }: Repository, targetId: string, tipId: string): string[] {
  return getCommitsMissingFrom(commits, targetId, tipId).filter(
    (commitId) => commits[commitId].parents.length < 2,
  );
}

const toPick = (commitId: string): ReplayStep => ({
  action: "pick",
  commitId,
  opensEditor: false,
});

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
  return replaySteps(repository, {
    kind,
    steps: commitIds.map(toPick),
    originalHead: repository.head,
    originalCommitId: requireHeadCommitId(repository),
    foldedMessage: null,
    createdLines: [],
  });
}

interface ReplayPlan {
  kind: "rebase" | "cherry-pick" | "revert";
  steps: ReplayStep[];
  originalHead: Head;
  originalCommitId: string;
  /** Message so far of the commit that squash and fixup are folding into. */
  foldedMessage: string | null;
  createdLines: string[];
}

/** Re-applies the change of each commit on top of HEAD, one after another. */
function replaySteps(repository: Repository, plan: ReplayPlan): CommandResult {
  const [step, ...laterSteps] = plan.steps;
  if (!step) return finishReplay(repository, plan);

  const { commits } = repository;
  const source = commits[step.commitId];
  const headCommitId = requireHeadCommitId(repository);
  // Already in the right place, so only its message has to change.
  if (step.action === "reword" && source.parents[0] === headCommitId) {
    return askForMessage(
      moveHead(checkOutTree(repository, source.tree), source.id, "rebase: fast-forward"),
      plan,
      source.message,
    );
  }

  const parentTree = source.parents[0] ? commits[source.parents[0]].tree : {};
  const [base, incoming] =
    plan.kind === "revert" ? [source.tree, parentTree] : [parentTree, source.tree];
  const { tree, conflictedPaths } = mergeTrees(base, repository.index, incoming, {
    ours: "HEAD",
    theirs: `${step.commitId} (${getSubject(source.message)})`,
  });
  const foldedMessage = plan.foldedMessage ?? commits[headCommitId].message;
  const message = {
    pick: plan.kind === "revert" ? `Revert "${getSubject(source.message)}"` : source.message,
    reword: source.message,
    squash: `${foldedMessage}\n\n${source.message}`,
    fixup: foldedMessage,
  }[step.action];

  if (conflictedPaths.length > 0) {
    return stopForConflict(checkOutTree(repository, tree), {
      kind: plan.kind,
      message,
      incomingCommitId: step.commitId,
      conflictedPaths,
      unfinishedSteps: plan.steps,
      originalHead: plan.originalHead,
      originalCommitId: plan.originalCommitId,
    });
  }
  if (!foldsIntoPrevious(step) && getChangedPaths(repository.index, tree).length === 0) {
    if (plan.kind === "rebase") return replaySteps(repository, { ...plan, steps: laterSteps });
    throw new CommandError(
      `Nothing to do: the change from ${step.commitId} is ${plan.kind === "revert" ? "already gone" : "already here"}.`,
    );
  }
  return commitStep(checkOutTree(repository, tree), plan, message);
}

/** Commits what the first step staged, or folds it into the commit before it. */
function commitStep(repository: Repository, plan: ReplayPlan, message: string): CommandResult {
  const [step, ...laterSteps] = plan.steps;
  if (foldsIntoPrevious(step)) {
    if (foldsIntoPrevious(laterSteps[0])) {
      return replaySteps(repository, { ...plan, steps: laterSteps, foldedMessage: message });
    }
    return step.opensEditor
      ? askForMessage(repository, plan, message)
      : replaceCommitOfStep(repository, plan, message);
  }

  const subject = getSubject(message);
  const { repository: committedRepository, commitId } = addCommit(repository, {
    parents: [requireHeadCommitId(repository)],
    message,
    tree: repository.index,
    bornOn: plan.originalHead.kind === "branch" ? plan.originalHead.name : "HEAD",
  });
  const movedRepository = moveHead(
    committedRepository,
    commitId,
    `${plan.kind === "rebase" ? "rebase (pick)" : plan.kind}: ${subject}`,
  );
  const createdLines = [...plan.createdLines, `${step.commitId} became ${commitId}  ${subject}`];
  return step.opensEditor
    ? askForMessage(movedRepository, { ...plan, createdLines }, message)
    : replaySteps(movedRepository, { ...plan, steps: laterSteps, createdLines });
}

/** Opens the editor for the commit that HEAD is on, and waits. */
function askForMessage(repository: Repository, plan: ReplayPlan, message: string): CommandResult {
  return {
    repository: {
      ...repository,
      editor: { file: "COMMIT_EDITMSG", text: createMessageText(message) },
      pendingOperation: {
        kind: plan.kind,
        message,
        incomingCommitId: plan.steps[0].commitId,
        conflictedPaths: [],
        unfinishedSteps: plan.steps,
        originalHead: plan.originalHead,
        originalCommitId: plan.originalCommitId,
      },
    },
    succeeded: true,
    output: [
      ...toOutput(plan.createdLines.join("\n"), "success"),
      ...toOutput(WAITING_FOR_EDITOR),
    ],
  };
}

/** Finishes a reword, or a group of folded commits, and moves on to the next step. */
function replaceCommitOfStep(
  repository: Repository,
  plan: ReplayPlan,
  message: string,
): CommandResult {
  const [step, ...laterSteps] = plan.steps;
  const {
    repository: replacedRepository,
    commitId,
    replacedId,
  } = replaceHeadCommit(repository, message, `rebase (${step.action})`);
  return replaySteps(replacedRepository, {
    ...plan,
    steps: laterSteps,
    foldedMessage: null,
    createdLines: [
      ...plan.createdLines,
      `${replacedId} became ${commitId}  ${getSubject(message)}`,
    ],
  });
}

function resumePlan(kind: ReplayPlan["kind"], operation: PendingOperation): ReplayPlan {
  return {
    kind,
    steps: operation.unfinishedSteps,
    originalHead: operation.originalHead,
    originalCommitId: operation.originalCommitId,
    foldedMessage: null,
    createdLines: [],
  };
}

function finishReplay(repository: Repository, plan: ReplayPlan): CommandResult {
  const { createdLines } = plan;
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

  const plan = resumePlan(operation.kind, operation);
  const [step, ...laterSteps] = plan.steps;
  const hasChanges = getChangedPaths(getHeadTree(repository), tree).length > 0;
  return hasChanges || foldsIntoPrevious(step)
    ? commitStep(checkOutTree(settledRepository, tree), plan, message)
    : replaySteps(settledRepository, { ...plan, steps: laterSteps });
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
      `HEAD is now at ${targetId} ${getSubject(target.message)}`,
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
