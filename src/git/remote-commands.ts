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
  getSubject,
  isAncestor,
  mergeTrees,
} from "./repository";
import {
  CommandError,
  type CommandResult,
  type Commit,
  type CommitStore,
  type PullRequest,
  type RemoteRepository,
  type Repository,
} from "./types";

const ACCOUNT = "you";

function requireRemote(repository: Repository, name = "origin"): RemoteRepository {
  const remote = getConnectedRemotes(repository).get(name);
  if (remote) return remote;
  const { original } = repository;
  const isKnownName = name === "origin" || (name === "upstream" && original);
  const url = name === "upstream" ? original?.url : "https://github.com/you/gitTimeline.git";
  throw new CommandError(
    `fatal: '${name}' does not appear to be a git repository`,
    isKnownName ? `Connect one with git remote add ${name} ${url}` : undefined,
  );
}

/** The remotes that `git remote` would list. */
function getConnectedRemotes({ remote, original }: Repository): Map<string, RemoteRepository> {
  const remotes = new Map<string, RemoteRepository>();
  if (remote) remotes.set("origin", remote);
  if (original?.isConnected) remotes.set("upstream", original);
  return remotes;
}

/** Where pull requests are opened: in the original, or in your own repository if it isn't a fork. */
function getPullRequestHome(repository: Repository): RemoteRepository {
  return repository.original ?? requireRemote(repository);
}

/** Changes the original if there is one, and your own repository on GitHub otherwise. */
function updatePullRequestHome(
  repository: Repository,
  changes: Partial<RemoteRepository>,
): Repository {
  return repository.original
    ? { ...repository, original: { ...repository.original, ...changes } }
    : { ...repository, remote: { ...requireRemote(repository), ...changes } };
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
    const lines = [...getConnectedRemotes(repository)].map(([remoteName, remote]) =>
      flags.has("--verbose")
        ? `${remoteName}  ${remote.url} (fetch)\n${remoteName}  ${remote.url} (push)`
        : remoteName,
    );
    return succeed(repository, lines.join("\n"));
  }
  if (action !== "add" || !name || !url) {
    throw new CommandError("usage: git remote add <name> <url>");
  }
  if (name === "upstream" && repository.original) return connectOriginal(repository, url);
  if (name !== "origin") {
    throw new CommandError(
      repository.original
        ? "This site simulates two remotes, called origin and upstream."
        : "This site simulates one remote here, and it has to be called origin.",
    );
  }
  if (repository.remote) throw new CommandError("error: remote origin already exists.");
  return succeed({
    ...repository,
    remote: { url, commits: {}, branches: {}, pullRequests: [] },
  });
};

function connectOriginal(repository: Repository, url: string): CommandResult {
  const original = repository.original!;
  if (original.isConnected) throw new CommandError("error: remote upstream already exists.");
  if (url !== original.url) {
    throw new CommandError(
      `This site doesn't know a repository at ${url}`,
      `The original is at ${original.url}`,
    );
  }
  return succeed({ ...repository, original: { ...original, isConnected: true } });
}

export const push: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--set-upstream", "--force", "--force-with-lease"],
    aliases: { "-u": "--set-upstream", "-f": "--force" },
  });
  const [remoteName, namedBranch] = positionals;
  const remote = requireRemote(repository, remoteName);
  if (remoteName === "upstream") {
    throw new CommandError(
      `remote: Permission to ${getFullName(remote)}.git denied to ${ACCOUNT}.\nfatal: unable to access '${remote.url}': The requested URL returned error: 403`,
      "The original isn't yours to change. Push to your fork, origin, and open a pull request.",
    );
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

export const fetch: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--all", "--prune"],
    aliases: { "-p": "--prune" },
  });
  if (!flags.has("--all")) return fetchRemote(repository, positionals[0] ?? "origin");

  let result = succeed(repository);
  for (const name of getConnectedRemotes(repository).keys()) {
    const { repository: fetchedRepository, output } = fetchRemote(result.repository, name);
    result = {
      repository: fetchedRepository,
      output: [...result.output, ...toOutput(`Fetching ${name}`, "plain"), ...output],
      succeeded: true,
    };
  }
  return result;
};

function fetchRemote(repository: Repository, name: string): CommandResult {
  const remote = requireRemote(repository, name);
  let commits = repository.commits;
  const remoteTracking: Record<string, string> = { ...repository.remoteTracking };
  const lines: string[] = [];

  for (const [branch, remoteId] of Object.entries(remote.branches)) {
    const trackingName = `${name}/${branch}`;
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
}

export const pull: Command = (repository, commandArguments) => {
  const { flags, positionals } = parseArguments(commandArguments, {
    flags: ["--rebase", "--no-rebase", "--ff-only"],
  });
  requireNoPendingOperation(repository);
  const branch = requireBranch(repository);
  const [remoteName = "origin", remoteBranch] = positionals;
  if (remoteName === "upstream" && !remoteBranch) {
    requireRemote(repository, remoteName);
    throw new CommandError(
      "You asked to pull from the remote 'upstream', but did not specify a branch.",
      "Name it as well: git pull upstream main",
    );
  }
  const trackingName = `${remoteName}/${remoteBranch ?? branch}`;
  const fetched = fetchRemote(repository, remoteName);
  if (!(trackingName in fetched.repository.remoteTracking)) {
    if (remoteBranch) {
      throw new CommandError(`fatal: couldn't find remote ref ${remoteBranch}`);
    }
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
  const home = getPullRequestHome(repository);
  const headBranch = requireBranch(repository);
  const headName = repository.original ? `${ACCOUNT}:${headBranch}` : headBranch;
  const baseBranch = values["--base"] ?? "main";
  const headId = remote.branches[headBranch];
  const baseId = home.branches[baseBranch];

  if (headBranch === baseBranch && !repository.original) {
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
  if (headId in home.commits && isAncestor(home.commits, headId, baseId)) {
    throw new CommandError(`No commits between ${baseBranch} and ${headName}`);
  }
  const existingPullRequest = home.pullRequests.find(
    (pullRequest) => pullRequest.state === "open" && pullRequest.headBranch === headBranch,
  );
  if (existingPullRequest) {
    throw new CommandError(
      `A pull request for ${headBranch} already exists: #${existingPullRequest.number}`,
    );
  }

  const title = flags.has("--fill") ? getSubject(remote.commits[headId].message) : values["--title"]?.trim();
  if (!title) {
    throw new CommandError("Give the pull request a title with --title, or use --fill.");
  }
  const number = home.pullRequests.length + 1;
  const homeName = repository.original ? getFullName(home) : `${ACCOUNT}/gitTimeline`;
  return succeed(
    updatePullRequestHome(repository, {
      pullRequests: [
        ...home.pullRequests,
        { number, title, headBranch, baseBranch, state: "open" },
      ],
    }),
    `Creating pull request for ${headName} into ${baseBranch} in ${homeName}\nhttps://github.com/${homeName}/pull/${number}`,
    "success",
  );
};

const listPullRequests: Command = (repository) => {
  const openPullRequests = getPullRequestHome(repository).pullRequests.filter(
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
  const home = getPullRequestHome(repository);
  const currentBranch = getCurrentBranch(repository);
  const pullRequest = home.pullRequests.find((candidate) =>
    positionals[0]
      ? String(candidate.number) === positionals[0].replace("#", "")
      : candidate.state === "open" && candidate.headBranch === currentBranch,
  );
  if (!pullRequest) throw new CommandError("no pull requests found for this branch");
  if (pullRequest.state === "merged") {
    throw new CommandError(`Pull request #${pullRequest.number} was already merged`);
  }
  if (repository.original) {
    throw new CommandError(
      `You don't have permission to merge pull requests in ${getFullName(home)}`,
      "Only the people who own the original can let your work in.",
    );
  }
  if (flags.has("--merge") === flags.has("--squash")) {
    throw new CommandError(
      "Say how to merge it: --merge or --squash",
      "--merge keeps every commit and ties them in with a merge commit. --squash folds them into one.",
    );
  }

  const { number, title, headBranch, baseBranch } = pullRequest;
  const { repository: mergedRepository, conflictedPaths } = completePullRequest(
    repository,
    pullRequest,
    flags.has("--merge") ? "merge" : "squash",
  );
  if (conflictedPaths.length > 0) {
    throw new CommandError(
      `Pull request #${number} is not mergeable: ${conflictedPaths.join(", ")} has conflicts`,
      `Merge ${baseBranch} into ${headBranch} on your machine, fix the conflict, and push again.`,
    );
  }

  return succeed(
    mergedRepository,
    `${flags.has("--merge") ? "Merged" : "Squashed and merged"} pull request #${number} (${title})`,
    "success",
  );
};

function completePullRequest(
  repository: Repository,
  { number, title, headBranch, baseBranch }: PullRequest,
  method: "merge" | "squash",
): { repository: Repository; conflictedPaths: string[] } {
  const remote = requireRemote(repository);
  const home = getPullRequestHome(repository);
  const headId = remote.branches[headBranch];
  const baseId = home.branches[baseBranch];
  const commits = copyHistory(remote.commits, home.commits, headId);
  const mergeBaseId = findMergeBase(commits, baseId, headId);
  const { tree, conflictedPaths } = mergeTrees(
    mergeBaseId ? commits[mergeBaseId].tree : {},
    commits[baseId].tree,
    commits[headId].tree,
    { ours: baseBranch, theirs: headBranch },
  );
  const pullRequests = home.pullRequests.map((candidate) =>
    candidate.number === number ? { ...candidate, state: "merged" as const } : candidate,
  );
  return {
    repository: addRemoteCommit(
      updatePullRequestHome(repository, {
        commits: method === "merge" ? commits : home.commits,
        pullRequests,
      }),
      baseBranch,
      {
        parents: method === "merge" ? [baseId, headId] : [baseId],
        message:
          method === "merge"
            ? `Merge pull request #${number} from ${ACCOUNT}/${headBranch}`
            : `${title} (#${number})`,
        tree,
      },
    ),
    conflictedPaths,
  };
}

/** The owners of the original merge every pull request that is open. */
export function mergeAsOwner(repository: Repository): Repository {
  return getPullRequestHome(repository)
    .pullRequests.filter(({ state }) => state === "open")
    .reduce(
      (current, pullRequest) => completePullRequest(current, pullRequest, "merge").repository,
      repository,
    );
}

function getFullName({ url }: RemoteRepository): string {
  return url.replace("https://github.com/", "").replace(/\.git$/, "");
}

/** Creates a commit that only exists on GitHub until somebody fetches it. */
function addRemoteCommit(
  repository: Repository,
  branch: string,
  details: Pick<Commit, "parents" | "message" | "tree">,
): Repository {
  const home = getPullRequestHome(repository);
  const sequence = repository.sequence + 1;
  const commit = buildCommit(
    { ...repository.commits, ...home.commits },
    { ...details, sequence, bornOn: branch },
  );
  return {
    ...updatePullRequestHome(repository, {
      commits: { ...home.commits, [commit.id]: commit },
      branches: { ...home.branches, [branch]: commit.id },
    }),
    sequence,
  };
}

/** Somebody else pushes a commit to GitHub while you are working. In a fork: to the original. */
export function pushAsTeammate(
  repository: Repository,
  branch: string,
  message: string,
  file: { path: string; content: string },
): Repository {
  const home = getPullRequestHome(repository);
  const parentId = home.branches[branch];
  return addRemoteCommit(repository, branch, {
    parents: parentId ? [parentId] : [],
    message,
    tree: {
      ...(parentId ? home.commits[parentId].tree : {}),
      [file.path]: file.content,
    },
  });
}
