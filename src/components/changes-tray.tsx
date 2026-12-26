import { getFileChanges } from "@/git/file-commands";
import { getChangedPaths } from "@/git/repository";
import type { Repository } from "@/git/types";

interface ChangesTrayProps {
  repository: Repository;
  className?: string;
}

/** Work that isn't in any commit yet, so the timeline itself can't show it. */
export function ChangesTray({ repository, className = "" }: ChangesTrayProps) {
  if (!repository.isInitialized) return null;
  const { stagedPaths, unstagedPaths, conflictedPaths } = getFileChanges(repository);
  const rows = [
    { name: "Edited", paths: [...unstagedPaths, ...conflictedPaths] },
    { name: "Staged", paths: stagedPaths },
    {
      name: "Stashed",
      paths: repository.stashes.flatMap(({ baseCommitId, tree }) =>
        getChangedPaths(repository.commits[baseCommitId].tree, tree),
      ),
    },
  ].filter(({ paths }) => paths.length > 0);
  if (rows.length === 0) return null;

  return (
    <dl
      aria-label="Work that isn't committed"
      className={`grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm lg:text-base ${className}`}
    >
      {rows.map(({ name, paths }) => (
        <div key={name} className="contents">
          <dt className="text-ink-muted">{name}</dt>
          <dd className="truncate font-mono">{[...new Set(paths)].join(", ")}</dd>
        </div>
      ))}
    </dl>
  );
}
