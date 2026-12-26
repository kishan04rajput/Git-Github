import { getAncestors, getCurrentBranch, getHeadCommitId } from "@/git/repository";
import type { CommitStore, Repository } from "@/git/types";

export interface GraphLabel {
  name: string;
  commitId: string;
  kind: "branch" | "remote-branch" | "tag";
  /** Set while a command is being previewed: where a label would land, or that it would go. */
  change?: "arriving" | "leaving";
}

/** What the command in the prompt would change, drawn on top of the current history. */
export interface GraphPreview {
  arrivingCommitIds: ReadonlySet<string>;
  /** Commits that no label would lead to any more. */
  leavingCommitIds: ReadonlySet<string>;
  headCommitId: string | null;
}

/** Everything the timeline needs to draw one copy of the history. */
export interface GraphView {
  commits: CommitStore;
  labels: GraphLabel[];
  /** Null for GitHub's copy: nobody is standing in it. */
  head: { commitId: string; branch: string | null } | null;
  preview?: GraphPreview;
}

export function createLocalView(repository: Repository): GraphView {
  const headCommitId = getHeadCommitId(repository);
  return {
    commits: repository.commits,
    labels: [
      ...toLabels(repository.branches, "branch"),
      ...toLabels(repository.remoteTracking, "remote-branch"),
      ...toLabels(repository.tags, "tag"),
    ],
    head: headCommitId
      ? { commitId: headCommitId, branch: getCurrentBranch(repository) }
      : null,
  };
}

export function createRemoteView(repository: Repository): GraphView | null {
  const { remote } = repository;
  if (!remote) return null;
  // GitHub only shows what its branches can reach.
  const reachableIds = new Set(
    Object.values(remote.branches).flatMap((commitId) => [
      ...getAncestors(remote.commits, commitId),
    ]),
  );
  return {
    commits: Object.fromEntries(
      Object.entries(remote.commits).filter(([commitId]) => reachableIds.has(commitId)),
    ),
    labels: toLabels(remote.branches, "branch"),
    head: null,
  };
}

function toLabels(
  targets: Readonly<Record<string, string>>,
  kind: GraphLabel["kind"],
): GraphLabel[] {
  return Object.entries(targets).map(([name, commitId]) => ({ name, commitId, kind }));
}

/** One sentence for people who can't see the drawing. */
export function describeView(view: GraphView): string {
  const commitCount =
    Object.keys(view.commits).length - (view.preview?.arrivingCommitIds.size ?? 0);
  if (commitCount === 0) return "An empty timeline. There are no commits yet.";
  const position = view.head
    ? view.head.branch
      ? ` You are on ${view.head.branch}, at commit ${view.head.commitId}: ${view.commits[view.head.commitId].message}.`
      : ` You are at commit ${view.head.commitId}, without a branch.`
    : "";
  const labels = view.labels
    .filter(({ change }) => change !== "arriving")
    .map(({ name, commitId }) => `${name} points at ${commitId}`)
    .join(", ");
  return `A timeline with ${commitCount} ${commitCount === 1 ? "commit" : "commits"}.${position} ${labels}.`;
}
