import {
  parseArguments,
  requireNoPendingOperation,
  succeed,
  toOutput,
  type Command,
} from "./command-helpers";
import { mergeRevision, rebaseOnto } from "./history-commands";
import {
  buildCommit,
  findMergeBase,
  getAncestors,
  getCurrentBranch,
  isAncestor,
  mergeTrees,
} from "./repository";
import {
  CommandError,
  type Commit,
  type CommitStore,
  type RemoteRepository,
  type Repository,
} from "./types";

const ACCOUNT = "you";

function requireRemote(repository: Repository): RemoteRepository {
  if (!repository.remote) {
    throw new CommandError(
      "fatal: 'origin' does not appear to be a git repository",
      "Connect one with git remote add origin https://github.com/you/gitTimeline.git",
    );
  }
  return repository.remote;
}

function requireBranch(repository: Repository): string {
  const currentBranch = getCurrentBranch(repository);
  if (!currentBranch) throw new CommandError("fatal: You are not currently on a branch.");
  return currentBranch;
}

function copyHistory(from: CommitStore, to: CommitStore, tipId: string): CommitStore {
  const copiedCommits: Record<string, Commit> = { ...to };
  for (const commitId of getAncestors(from, tipId)) copiedCommits[commitId] = from[commitId];
  return copiedCommits;
}

export const manageRemotes: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--verbose"],
    aliases: { "-v": "--verbose" },
  });
  const [action, name, url] = positionals;

  if (!action) {
    if (!repository.remote) return succeed(repository);
    const { url: remoteUrl } = repository.remote;
    return succeed(
      repository,
      flags.has("--verbose")
        ? `origin  ${remoteUrl} (fetch)\norigin  ${remoteUrl} (push)`
        : "origin",
    );
  }
  if (action !== "add" || !name || !url) {
    throw new CommandError("usage: git remote add origin <url>");
  }
  if (name !== "origin") {
    throw new CommandError("This site simulates one remote, and it has to be called origin.");
  }
  if (repository.remote) throw new CommandError("error: remote origin already exists.");
  return succeed({
    ...repository,
    remote: { url, commits: {}, branches: {}, pullRequests: [] },
  });
};

export const push: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--set-upstream", "--force", "--force-with-lease"],
    aliases: { "-u": "--set-upstream", "-f": "--force" },
  });
  const remote = requireRemote(repository);
  const [remoteName, namedBranch] = positionals;
  if (remoteName && remoteName !== "origin") {
    throw new CommandError(`fatal: '${remoteName}' does not appear to be a git repository`);
  }

  const branch = namedBranch ?? requireBranch(repository);
  const localId = repository.branches[branch];
  if (!localId) throw new CommandError(`error: src refspec ${branch} does not match any`);

  const hasUpstream = repository.upstreamBranches.includes(branch);
  if (!namedBranch && !hasUpstream) {
    throw new CommandError(
      `fatal: The current branch ${branch} has no upstream branch.`,
      `The first push has to say where the branch goes: git push -u origin ${branch}`,
    );
  }

  const trackingName = `origin/${branch}`;
  const remoteId: string | undefined = remote.branches[branch];
  const upstreamBranches =
    flags.has("--set-upstream") && !hasUpstream
      ? [...repository.upstreamBranches, branch]
      : repository.upstreamBranches;
  if (remoteId === localId) {
    return succeed({ ...repository, upstreamBranches }, "Everything up-to-date");
  }

  const isKnownLocally = remoteId === undefined || remoteId in repository.commits;
  const isFastForward =
    remoteId === undefined ||
    (isKnownLocally && isAncestor(repository.commits, remoteId, localId));
  const leaseIsStale =
    flags.has("--force-with-lease") && repository.remoteTracking[trackingName] !== remoteId;
  const isForced = flags.has("--force") || flags.has("--force-with-lease");

  if (leaseIsStale || (!isFastForward && !isForced)) {
    const reason = leaseIsStale ? "stale info" : isKnownLocally ? "non-fast-forward" : "fetch first";
    throw new CommandError(
      ` ! [rejected]        ${branch} -> ${branch} (${reason})\nerror: failed to push some refs to '${remote.url}'`,
      isKnownLocally && !leaseIsStale
        ? "GitHub has commits that your branch would erase. Bring them in first with git pull."
        : "GitHub has commits you haven't seen yet. Bring them in first with git pull.",
    );
  }

  const summary = !remoteId
    ? ` * [new branch]      ${branch} -> ${branch}`
    : isFastForward
      ? `   ${remoteId}..${localId}  ${branch} -> ${branch}`
      : ` + ${remoteId}...${localId} ${branch} -> ${branch} (forced update)`;
  const upstreamNote = flags.has("--set-upstream")
    ? `\nbranch '${branch}' set up to track 'origin/${branch}'.`
    : "";
  return succeed(
    {
      ...repository,
      upstreamBranches,
      remoteTracking: { ...repository.remoteTracking, [trackingName]: localId },
      remote: {
        ...remote,
        commits: copyHistory(repository.commits, remote.commits, localId),
        branches: { ...remote.branches, [branch]: localId },
      },
    },
    `To ${remote.url}\n${summary}${upstreamNote}`,
    "success",
  );
};

export const fetch: Command = (repository) => {
  const remote = requireRemote(repository);
  let commits = repository.commits;
  const remoteTracking: Record<string, string> = { ...repository.remoteTracking };
  const lines: string[] = [];

  for (const [branch, remoteId] of Object.entries(remote.branches)) {
    const trackingName = `origin/${branch}`;
    const knownId = remoteTracking[trackingName];
    if (knownId === remoteId) continue;
    commits = copyHistory(remote.commits, commits, remoteId);
    remoteTracking[trackingName] = remoteId;
    lines.push(
      knownId
        ? `   ${knownId}..${remoteId}  ${branch} -> ${trackingName}`
        : ` * [new branch]      ${branch} -> ${trackingName}`,
    );
  }

  if (lines.length > 0) lines.unshift(`From ${remote.url}`);
  return succeed({ ...repository, commits, remoteTracking }, lines.join("\n"), "success");
};

export const pull: Command = (repository, commandArguments) => {
  const { flags } = parseArguments(commandArguments, {
    flags: ["--rebase", "--no-rebase", "--ff-only"],
  });
  requireNoPendingOperation(repository);
  const branch = requireBranch(repository);
  const trackingName = `origin/${branch}`;
  const fetched = fetch(repository, []);
  if (!(trackingName in fetched.repository.remoteTracking)) {
    throw new CommandError(
      "There is no tracking information for the current branch.",
      `Push it once with git push -u origin ${branch}.`,
    );
  }

  const localId = fetched.repository.branches[branch];
  const remoteId = fetched.repository.remoteTracking[trackingName];
  const { commits } = fetched.repository;
  const hasDiverged =
    localId !== undefined &&
    !isAncestor(commits, localId, remoteId) &&
    !isAncestor(commits, remoteId, localId);

  if (hasDiverged && !flags.has("--rebase") && !flags.has("--no-rebase")) {
    // Real Git keeps the fetched commits even though the pull stops here.
    return {
      repository: fetched.repository,
      succeeded: false,
      output: [
        ...fetched.output,
        ...toOutput("fatal: Need to specify how to reconcile divergent branches.", "error"),
        ...toOutput(
          "Use git pull --rebase to replay your commits on top, or git pull --no-rebase to merge.",
          "hint",
        ),
      ],
    };
  }

  const integrated = flags.has("--rebase")
    ? rebaseOnto(fetched.repository, trackingName)
    : mergeRevision(fetched.repository, trackingName, {
        allowsFastForward: true,
        requiresFastForward: flags.has("--ff-only"),
      });
  return { ...integrated, output: [...fetched.output, ...integrated.output] };
};

/* ------------------------------------------------------- GitHub command line */

export const runGitHub: Command = (repository, [topic, action, ...commandArguments]) => {
  if (topic !== "pr") throw new CommandError("Only gh pr create, list and merge are simulated here.");
  switch (action) {
    case "create":
      return createPullRequest(repository, commandArguments);
    case "list":
      return listPullRequests(repository, commandArguments);
    case "merge":
      return mergePullRequest(repository, commandArguments);
    default:
      throw new CommandError("usage: gh pr create | gh pr list | gh pr merge");
  }
};

const createPullRequest: Command = (repository, commandArguments) => {
  const { flags, values } = parseArguments(commandArguments, {
    flags: ["--fill"],
    valueFlags: ["--title", "--body", "--base"],
    aliases: { "-t": "--title", "-b": "--body", "-B": "--base", "-f": "--fill" },
  });
  const remote = requireRemote(repository);
  const headBranch = requireBranch(repository);
  const baseBranch = values["--base"] ?? "main";
  const headId = remote.branches[headBranch];
  const baseId = remote.branches[baseBranch];

  if (headBranch === baseBranch) {
    throw new CommandError(
      `A pull request needs two branches, and you are on ${baseBranch}.`,
      "Do the work on its own branch, then push that branch.",
    );
  }
  if (!headId) {
    throw new CommandError(
      `GitHub doesn't have the branch ${headBranch} yet.`,
      `Push it first with git push -u origin ${headBranch}.`,
    );
  }
  if (!baseId) throw new CommandError(`GitHub doesn't have the branch ${baseBranch} yet.`);
  if (isAncestor(remote.commits, headId, baseId)) {
    throw new CommandError(`No commits between ${baseBranch} and ${headBranch}`);
  }
  const existingPullRequest = remote.pullRequests.find(
    (pullRequest) => pullRequest.state === "open" && pullRequest.headBranch === headBranch,
  );
  if (existingPullRequest) {
    throw new CommandError(
      `A pull request for ${headBranch} already exists: #${existingPullRequest.number}`,
    );
  }

  const title = flags.has("--fill") ? remote.commits[headId].message : values["--title"]?.trim();
  if (!title) {
    throw new CommandError("Give the pull request a title with --title, or use --fill.");
  }
  const number = remote.pullRequests.length + 1;
  return succeed(
    {
      ...repository,
      remote: {
        ...remote,
        pullRequests: [
          ...remote.pullRequests,
          { number, title, headBranch, baseBranch, state: "open" },
        ],
      },
    },
    `Creating pull request for ${headBranch} into ${baseBranch} in ${ACCOUNT}/gitTimeline\nhttps://github.com/${ACCOUNT}/gitTimeline/pull/${number}`,
    "success",
  );
};

const listPullRequests: Command = (repository) => {
  const openPullRequests = requireRemote(repository).pullRequests.filter(
    (pullRequest) => pullRequest.state === "open",
  );
  return succeed(
    repository,
    openPullRequests.length === 0
      ? "There are no open pull requests."
      : openPullRequests
          .map(({ number, title, headBranch }) => `#${number}  ${title}  ${headBranch}`)
          .join("\n"),
  );
};

const mergePullRequest: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--merge", "--squash"],
    aliases: { "-m": "--merge", "-s": "--squash" },
  });
  const remote = requireRemote(repository);
  const currentBranch = getCurrentBranch(repository);
  const pullRequest = remote.pullRequests.find((candidate) =>
    positionals[0]
      ? String(candidate.number) === positionals[0].replace("#", "")
      : candidate.state === "open" && candidate.headBranch === currentBranch,
  );
  if (!pullRequest) throw new CommandError("no pull requests found for this branch");
  if (pullRequest.state === "merged") {
    throw new CommandError(`Pull request #${pullRequest.number} was already merged`);
  }
  if (flags.has("--merge") === flags.has("--squash")) {
    throw new CommandError(
      "Say how to merge it: --merge or --squash",
      "--merge keeps every commit and ties them in with a merge commit. --squash folds them into one.",
    );
  }

  const { number, title, headBranch, baseBranch } = pullRequest;
  const headId = remote.branches[headBranch];
  const baseId = remote.branches[baseBranch];
  const mergeBaseId = findMergeBase(remote.commits, baseId, headId);
  const { tree, conflictedPaths } = mergeTrees(
    mergeBaseId ? remote.commits[mergeBaseId].tree : {},
    remote.commits[baseId].tree,
    remote.commits[headId].tree,
    { ours: baseBranch, theirs: headBranch },
  );
  if (conflictedPaths.length > 0) {
    throw new CommandError(
      `Pull request #${number} is not mergeable: ${conflictedPaths.join(", ")} has conflicts`,
      `Merge ${baseBranch} into ${headBranch} on your machine, fix the conflict, and push again.`,
    );
  }

  const mergedRepository = addRemoteCommit(repository, baseBranch, {
    parents: flags.has("--merge") ? [baseId, headId] : [baseId],
    message: flags.has("--merge")
      ? `Merge pull request #${number} from ${ACCOUNT}/${headBranch}`
      : `${title} (#${number})`,
    tree,
  });
  return succeed(
    {
      ...mergedRepository,
      remote: {
        ...mergedRepository.remote!,
        pullRequests: remote.pullRequests.map((candidate) =>
          candidate.number === number ? { ...candidate, state: "merged" } : candidate,
        ),
      },
    },
    `${flags.has("--merge") ? "Merged" : "Squashed and merged"} pull request #${number} (${title})`,
    "success",
  );
};

/** Creates a commit that only exists on GitHub until somebody fetches it. */
function addRemoteCommit(
  repository: Repository,
  branch: string,
  details: Pick<Commit, "parents" | "message" | "tree">,
): Repository {
  const remote = requireRemote(repository);
  const sequence = repository.sequence + 1;
  const commit = buildCommit(
    { ...repository.commits, ...remote.commits },
    { ...details, sequence, bornOn: branch },
  );
  return {
    ...repository,
    sequence,
    remote: {
      ...remote,
      commits: { ...remote.commits, [commit.id]: commit },
      branches: { ...remote.branches, [branch]: commit.id },
    },
  };
}

/** Somebody else pushes a commit to GitHub while you are working. */
export function pushAsTeammate(
  repository: Repository,
  branch: string,
  message: string,
  file: { path: string; content: string },
): Repository {
  const remote = requireRemote(repository);
  const parentId = remote.branches[branch];
  return addRemoteCommit(repository, branch, {
    parents: parentId ? [parentId] : [],
    message,
    tree: {
      ...(parentId ? remote.commits[parentId].tree : {}),
      [file.path]: file.content,
    },
  });
}
