import { getFileChanges } from "@/git/file-commands";
import { getAncestors, getChangedPaths, getCurrentBranch, sortByAge } from "@/git/repository";
import type { CommitStore, Repository } from "@/git/types";

/**
 * Says what still differs from the goal, without saying how to fix it. An empty list means the
 * goal is reached. Hashes and messages don't matter, only files and the shape of the history.
 */
export function describeDifferences(repository: Repository, goal: Repository): string[] {
  if (repository.isInitialized !== goal.isInitialized) {
    return [
      goal.isInitialized
        ? "This folder isn't a Git repository yet."
        : "The goal isn't a Git repository yet.",
    ];
  }

  const numberHistory = createHistoryNumbering();
  const goalBranch = getCurrentBranch(goal);
  const currentBranch = getCurrentBranch(repository);

  if (repository.pendingOperation) {
    return [`The ${repository.pendingOperation.kind} isn't finished yet.`];
  }

  const missingBranches = Object.keys(goal.branches).filter((name) => !(name in repository.branches));
  const extraBranches = Object.keys(repository.branches).filter((name) => !(name in goal.branches));
  const sharedBranches = Object.keys(goal.branches).filter((name) => name in repository.branches);
  const fileChanges = getFileChanges(repository);
  const goalFileChanges = getFileChanges(goal);
  const goalHasUncommittedWork =
    goalFileChanges.stagedPaths.length + goalFileChanges.unstagedPaths.length > 0;
  const workDifferences = goalHasUncommittedWork
    ? describeUncommittedDifferences(repository, goal, fileChanges, goalFileChanges)
    : fileChanges.stagedPaths.length + fileChanges.unstagedPaths.length > 0
      ? ["You have work that isn't committed."]
      : [];

  return [
    ...missingBranches.map((name) => `The goal has a branch \`${name}\`. You don't.`),
    ...extraBranches.map((name) => `You have a branch \`${name}\`. The goal doesn't.`),
    ...sharedBranches.flatMap((name) => {
      const commitId = repository.branches[name];
      const goalId = goal.branches[name];
      if (numberHistory(repository.commits, commitId) === numberHistory(goal.commits, goalId)) return [];
      const files = repository.commits[commitId].tree;
      const goalFiles = goal.commits[goalId].tree;
      const differentPaths = getChangedPaths(files, goalFiles);
      const rewrittenPath = differentPaths.find((path) => path in files && path in goalFiles);
      if (rewrittenPath) {
        return [`On \`${name}\`, \`${rewrittenPath}\` doesn't say what it says in the goal.`];
      }
      return differentPaths.length === 0
        ? [`\`${name}\` has the right files, but a different history.`]
        : [`\`${name}\` isn't where the goal has it.`];
    }),
    ...workDifferences,
    ...(currentBranch !== goalBranch
      ? [`${currentBranch ? `You are on \`${currentBranch}\`` : "You aren't on a branch"}. The goal ends on \`${goalBranch}\`.`]
      : []),
  ];
}

type FileChanges = ReturnType<typeof getFileChanges>;

function describeUncommittedDifferences(
  repository: Repository,
  goal: Repository,
  fileChanges: FileChanges,
  goalFileChanges: FileChanges,
): string[] {
  const stagedSet = new Set(fileChanges.stagedPaths);
  const unstagedSet = new Set(fileChanges.unstagedPaths);
  const goalStagedSet = new Set(goalFileChanges.stagedPaths);
  const goalUnstagedSet = new Set(goalFileChanges.unstagedPaths);

  const stagedDifferences = [
    ...fileChanges.stagedPaths
      .filter((path) => !goalStagedSet.has(path))
      .map((path) => `\`${path}\` shouldn't be staged.`),
    ...goalFileChanges.stagedPaths
      .filter((path) => !stagedSet.has(path))
      .map((path) => `The goal has \`${path}\` staged. You don't.`),
    ...goalFileChanges.stagedPaths
      .filter((path) => stagedSet.has(path) && repository.index[path] !== goal.index[path])
      .map((path) => `The staged copy of \`${path}\` doesn't match the goal.`),
  ];

  const unstagedDifferences = [
    ...fileChanges.unstagedPaths
      .filter((path) => !goalUnstagedSet.has(path))
      .map((path) => `\`${path}\` shouldn't have uncommitted changes.`),
    ...goalFileChanges.unstagedPaths
      .filter((path) => !unstagedSet.has(path))
      .map((path) => `The goal leaves \`${path}\` uncommitted. You don't.`),
    ...goalFileChanges.unstagedPaths
      .filter(
        (path) => unstagedSet.has(path) && repository.workingTree[path] !== goal.workingTree[path],
      )
      .map((path) => `\`${path}\` doesn't say what it says in the goal.`),
  ];

  return [...stagedDifferences, ...unstagedDifferences];
}

/** Gives two commits the same number when their files match, and so do those of all their ancestors. */
function createHistoryNumbering() {
  const numbers = new Map<string, number>();
  return (commits: CommitStore, tipId: string): number => {
    const numberById: Record<string, number> = {};
    for (const commitId of sortByAge(commits, [...getAncestors(commits, tipId)])) {
      const { tree, parents } = commits[commitId];
      const history = JSON.stringify([
        Object.entries(tree).sort(([first], [second]) => (first < second ? -1 : 1)),
        parents.map((parentId) => numberById[parentId]).sort(),
      ]);
      if (!numbers.has(history)) numbers.set(history, numbers.size);
      numberById[commitId] = numbers.get(history)!;
    }
    return numberById[tipId];
  };
}
