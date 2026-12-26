/** File path mapped to file content. */
export type FileTree = Readonly<Record<string, string>>;

export interface Commit {
  id: string;
  parents: string[];
  message: string;
  tree: FileTree;
  /** Creation order. A child always has a higher sequence than its parents. */
  sequence: number;
  /** Branch that was checked out when the commit was created. */
  bornOn: string;
}

export type CommitStore = Readonly<Record<string, Commit>>;

export type Head =
  | { kind: "branch"; name: string }
  | { kind: "detached"; commitId: string };

export interface ReflogEntry {
  commitId: string;
  description: string;
}

/** Tracked changes that were put aside with `git stash`. */
export interface Stash {
  description: string;
  /** The commit the changes were made on. */
  baseCommitId: string;
  tree: FileTree;
}

/** A merge, rebase, cherry-pick or revert that stopped because of a conflict. */
export interface PendingOperation {
  kind: "merge" | "rebase" | "cherry-pick" | "revert";
  message: string;
  incomingCommitId: string;
  conflictedPaths: string[];
  remainingCommitIds: string[];
  originalHead: Head;
  originalCommitId: string;
}

export interface PullRequest {
  number: number;
  title: string;
  headBranch: string;
  baseBranch: string;
  state: "open" | "merged";
}

export interface RemoteRepository {
  url: string;
  commits: CommitStore;
  branches: Readonly<Record<string, string>>;
  pullRequests: PullRequest[];
}

export interface Repository {
  isInitialized: boolean;
  commits: CommitStore;
  branches: Readonly<Record<string, string>>;
  tags: Readonly<Record<string, string>>;
  head: Head;
  previousBranch: string | null;
  workingTree: FileTree;
  index: FileTree;
  /** Newest entry first, so `HEAD@{n}` is `reflog[n]`. */
  reflog: ReflogEntry[];
  /** Newest entry first, so `stash@{n}` is `stashes[n]`. */
  stashes: readonly Stash[];
  pendingOperation: PendingOperation | null;
  remote: RemoteRepository | null;
  /** Last known position of each remote branch, keyed like `origin/main`. */
  remoteTracking: Readonly<Record<string, string>>;
  /** Local branches that were pushed with `-u`. */
  upstreamBranches: readonly string[];
  /** When true, `git commit` invents a small change if nothing is staged. */
  stagesChangesAutomatically: boolean;
  sequence: number;
}

export interface OutputLine {
  text: string;
  tone: "plain" | "success" | "error" | "hint";
}

export interface CommandResult {
  repository: Repository;
  output: OutputLine[];
  succeeded: boolean;
}

/** Thrown by commands that refuse to run. The repository stays untouched. */
export class CommandError extends Error {
  constructor(
    message: string,
    readonly hint?: string,
  ) {
    super(message);
  }
}
