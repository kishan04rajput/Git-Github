import { describe, expect, it } from "vitest";
import { createRepository, getHeadCommitId, resolveRevision } from "@/git/repository";
import { pushAsTeammate } from "@/git/remote-commands";
import { runCommand, splitWords } from "@/git/run-command";
import { readOutput, runAll, startStory } from "./helpers";

const at = (repository: ReturnType<typeof startStory>, revision: string) => {
  const commitId = resolveRevision(repository, revision);
  if (!commitId) throw new Error(`${revision} does not resolve`);
  return repository.commits[commitId];
};

const DIVERGED = [
  'git commit -m "one"',
  "git switch -c side",
  'git commit -m "side work"',
  "git switch main",
  'git commit -m "two"',
];

const CONFLICTED = [
  'echo "closed" > door.txt',
  'git commit -m "door"',
  "git switch -c side",
  'echo "green" > door.txt',
  'git commit -m "green"',
  "git switch main",
  'echo "red" > door.txt',
  'git commit -m "red"',
];

describe("input", () => {
  it("keeps quoted text together and isolates redirects", () => {
    expect(splitWords('echo "a > b" >file.txt')).toEqual(["echo", "a > b", ">", "file.txt"]);
    expect(splitWords("git commit -m “curly”")).toEqual(["git", "commit", "-m", "curly"]);
  });

  it("refuses unknown commands, unclosed quotes and reserved names without changing anything", () => {
    const repository = startStory(['git commit -m "one"']);
    for (const input of [
      "git stash",
      'git commit -m "open',
      "git switch constructor",
      "git switch --detach constructor~1",
      "git tag __proto__",
      "git branch --bogus",
      "commit",
      "rm -rf /",
    ]) {
      const result = runCommand(repository, input);
      expect(result.succeeded, input).toBe(false);
      expect(result.repository, input).toBe(repository);
    }
  });
});

describe("staging and committing", () => {
  it("needs init, then add, then commit", () => {
    let repository = createRepository();
    expect(runCommand(repository, "git status").succeeded).toBe(false);
    repository = runAll(repository, ["git init", 'echo "The lamp is lit." > story.txt']);
    expect(readOutput(repository, "git status")).toContain("Untracked files:");
    expect(readOutput(repository, 'git commit -m "x"')).toContain("no changes added");
    repository = runAll(repository, ["git add story.txt"]);
    expect(readOutput(repository, "git status")).toContain("new file:   story.txt");
    repository = runAll(repository, ['git commit -m "Light the lamp"']);
    expect(readOutput(repository, "git status")).toContain("working tree clean");
    expect(at(repository, "HEAD")).toMatchObject({ parents: [], message: "Light the lamp" });
    expect(readOutput(repository, 'git commit -m "again"')).toContain("nothing to commit");
  });

  it("only commits tracked files with -am", () => {
    const repository = runAll(createRepository(), [
      "git init",
      'echo "1" > tracked.txt',
      "git add .",
      'git commit -m "first"',
      'echo "2" > tracked.txt',
      'echo "new" > untracked.txt',
      'git commit -am "second"',
    ]);
    expect(at(repository, "HEAD").tree).toEqual({ "tracked.txt": "2" });
    expect(repository.workingTree["untracked.txt"]).toBe("new");
  });

  it("amend replaces the commit instead of editing it", () => {
    const before = startStory(['git commit -m "one"', 'git commit -m "tpyo"']);
    const after = runAll(before, ['git commit --amend -m "typo"']);
    expect(at(after, "HEAD").parents).toEqual(at(before, "HEAD").parents);
    expect(getHeadCommitId(after)).not.toBe(getHeadCommitId(before));
    expect(after.commits[getHeadCommitId(before)!].message).toBe("tpyo");
  });
});

describe("branches", () => {
  it("a new branch is only a label on the current commit", () => {
    const before = startStory(['git commit -m "one"']);
    const after = runAll(before, ["git branch side"]);
    expect(after.commits).toBe(before.commits);
    expect(after.branches.side).toBe(after.branches.main);
    expect(after.head).toEqual({ kind: "branch", name: "main" });
  });

  it("refuses to delete unmerged work unless forced", () => {
    const repository = startStory(DIVERGED);
    expect(readOutput(repository, "git branch -d side")).toContain("not fully merged");
    expect(runAll(repository, ["git branch -D side"]).branches).not.toHaveProperty("side");
    expect(readOutput(repository, "git branch -D main")).toContain("standing on it");
  });

  it("carries uncommitted edits along, but never overwrites them", () => {
    const repository = runAll(startStory(CONFLICTED), ['echo "note" > note.txt']);
    expect(runAll(repository, ["git switch side"]).workingTree["note.txt"]).toBe("note");
    const edited = runAll(repository, ['echo "blue" > door.txt']);
    expect(readOutput(edited, "git switch side")).toContain("would be overwritten");
  });

  it("switch - returns to the previous branch and hashes need --detach", () => {
    const repository = startStory(DIVERGED);
    expect(runAll(repository, ["git switch -"]).head).toEqual({ kind: "branch", name: "side" });
    const hash = getHeadCommitId(repository);
    expect(readOutput(repository, `git switch ${hash}`)).toContain("--detach");
    expect(runAll(repository, [`git checkout ${hash}`]).head.kind).toBe("detached");
  });
});

describe("merge", () => {
  it("fast-forwards when nothing diverged", () => {
    const repository = startStory([
      'git commit -m "one"',
      "git switch -c side",
      'git commit -m "two"',
      "git switch main",
      "git merge side",
    ]);
    expect(repository.branches.main).toBe(repository.branches.side);
    expect(Object.keys(repository.commits)).toHaveLength(2);
  });

  it("creates a commit with two parents when both sides moved", () => {
    const repository = runAll(startStory(DIVERGED), ["git merge side"]);
    expect(at(repository, "HEAD").parents).toEqual([
      at(repository, "HEAD^1").id,
      repository.branches.side,
    ]);
    expect(readOutput(repository, "git merge side")).toBe("Already up to date.");
  });

  it("stops on a conflict and finishes once it is resolved", () => {
    const stopped = runCommand(startStory(CONFLICTED), "git merge side");
    expect(stopped.succeeded).toBe(false);
    expect(readOutput(stopped.repository, "cat door.txt")).toBe(
      "<<<<<<< HEAD\nred\n=======\ngreen\n>>>>>>> side",
    );
    expect(readOutput(stopped.repository, "git commit")).toContain("still has conflicts");
    expect(readOutput(stopped.repository, "git switch side")).toContain("still in progress");
    const resolved = runAll(stopped.repository, [
      'echo "both" > door.txt',
      "git add door.txt",
      "git commit",
    ]);
    expect(resolved.pendingOperation).toBeNull();
    expect(at(resolved, "HEAD").parents).toHaveLength(2);
    expect(at(resolved, "HEAD").tree["door.txt"]).toBe("both");
  });

  it("abort restores the state from before the merge", () => {
    const before = startStory(CONFLICTED);
    const after = runAll(runCommand(before, "git merge side").repository, ["git merge --abort"]);
    expect(after.workingTree).toEqual(before.workingTree);
    expect(after.branches).toEqual(before.branches);
  });
});

describe("rewriting history", () => {
  it("rebase copies commits and leaves the originals unreachable", () => {
    const before = runAll(startStory(DIVERGED), ["git switch side"]);
    const after = runAll(before, ["git rebase main"]);
    expect(at(after, "side~1").id).toBe(after.branches.main);
    expect(at(after, "side").message).toBe("side work");
    expect(after.branches.side).not.toBe(before.branches.side);
    expect(after.commits).toHaveProperty(before.branches.side);
    expect(after.head).toEqual({ kind: "branch", name: "side" });
  });

  it("a conflicted rebase can be continued or aborted", () => {
    const before = runAll(startStory(CONFLICTED), ["git switch side"]);
    const stopped = runCommand(before, "git rebase main").repository;
    expect(stopped.pendingOperation?.kind).toBe("rebase");
    expect(runAll(stopped, ["git rebase --abort"]).branches).toEqual(before.branches);
    expect(readOutput(stopped, "git reset --hard HEAD")).toContain("still in progress");
    const finished = runAll(stopped, [
      'echo "both" > door.txt',
      "git add .",
      "git rebase --continue",
    ]);
    expect(finished.head).toEqual({ kind: "branch", name: "side" });
    expect(at(finished, "side~1").id).toBe(finished.branches.main);
  });

  it("reset --hard drops commits and the reflog brings them back", () => {
    const before = startStory(['git commit -m "one"', 'git commit -m "two"', 'git commit -m "three"']);
    const reset = runAll(before, ["git reset --hard HEAD~2"]);
    expect(at(reset, "main").message).toBe("one");
    expect(reset.workingTree).toEqual(at(reset, "main").tree);
    expect(runAll(reset, ["git reset --hard HEAD@{1}"]).branches).toEqual(before.branches);
  });

  it("reset --soft keeps the change staged, --mixed keeps it unstaged", () => {
    const before = startStory(['git commit -m "one"', 'git commit -m "two"']);
    expect(readOutput(runAll(before, ["git reset --soft HEAD~1"]), "git status")).toContain(
      "Changes to be committed:",
    );
    expect(readOutput(runAll(before, ["git reset HEAD~1"]), "git status")).toContain(
      "Untracked files:",
    );
  });

  it("cherry-pick copies one change and revert undoes it", () => {
    const before = startStory(DIVERGED);
    const picked = runAll(before, ["git cherry-pick side"]);
    expect(at(picked, "HEAD").message).toBe("side work");
    expect(at(picked, "HEAD").parents).toEqual([before.branches.main]);
    const reverted = runAll(picked, ["git revert HEAD"]);
    expect(at(reverted, "HEAD").message).toBe('Revert "side work"');
    expect(at(reverted, "HEAD").tree).toEqual(at(before, "HEAD").tree);
  });

  it("keeps untracked files through a hard reset", () => {
    const repository = runAll(startStory(DIVERGED), ['echo "x" > note.txt', "git reset --hard HEAD~1"]);
    expect(repository.workingTree["note.txt"]).toBe("x");
  });
});

describe("GitHub", () => {
  const connected = () =>
    startStory([
      'git commit -m "one"',
      "git remote add origin https://github.com/you/gitTimeline.git",
      "git push -u origin main",
    ]);
  const teammateFile = { path: "teammate.txt", content: "hello" };

  it("requires an upstream for a bare push", () => {
    const repository = runAll(connected(), ["git switch -c side", 'git commit -m "two"']);
    expect(readOutput(repository, "git push")).toContain("has no upstream branch");
  });

  it("fetch moves origin/main but not main", () => {
    const before = pushAsTeammate(connected(), "main", "teammate", teammateFile);
    const after = runAll(before, ["git fetch"]);
    expect(after.remoteTracking["origin/main"]).toBe(before.remote!.branches.main);
    expect(after.branches.main).toBe(before.branches.main);
  });

  it("rejects a push that would erase work, then accepts it after pull --rebase", () => {
    const diverged = runAll(pushAsTeammate(connected(), "main", "teammate", teammateFile), [
      'git commit -m "mine"',
    ]);
    expect(readOutput(diverged, "git push")).toContain("fetch first");
    expect(readOutput(diverged, "git push --force-with-lease")).toContain("stale info");
    const stopped = runCommand(diverged, "git pull");
    expect(stopped.succeeded).toBe(false);
    expect(stopped.output.map(({ text }) => text).join()).toContain("divergent branches");
    const pushed = runAll(stopped.repository, ["git pull --rebase", "git push"]);
    expect(pushed.remote!.branches.main).toBe(pushed.branches.main);
    expect(readOutput(pushed, "git log --oneline")).toMatch(/mine\n.*teammate\n.*one$/);
  });

  it("opens and merges a pull request", () => {
    const opened = runAll(connected(), [
      "git switch -c side",
      'git commit -m "two"',
      "git push -u origin side",
      'gh pr create --title "Add two"',
    ]);
    expect(readOutput(opened, "gh pr merge")).toContain("--merge or --squash");
    const merged = runAll(opened, [
      "gh pr merge --merge",
      "git switch main",
      "git pull",
      "git branch -d side",
    ]);
    expect(at(merged, "main").parents).toHaveLength(2);
    expect(merged.remote!.pullRequests[0].state).toBe("merged");
    const squashed = runAll(opened, ["gh pr merge 1 --squash"]);
    const tip = squashed.remote!.commits[squashed.remote!.branches.main];
    expect(tip).toMatchObject({ message: "Add two (#1)", parents: [opened.branches.main] });
  });
});
