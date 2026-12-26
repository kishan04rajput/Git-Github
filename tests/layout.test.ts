import { describe, expect, it } from "vitest";
import { createLocalView } from "@/timeline/graph-view";
import { layOutTimeline } from "@/timeline/layout";
import { pushAsTeammate } from "@/git/remote-commands";
import { runAll, startStory } from "./helpers";

const layOut = (repository: ReturnType<typeof startStory>) => {
  const layout = layOutTimeline(createLocalView(repository));
  const find = (message: string) => layout.commits.filter((commit) => commit.message === message);
  return { layout, find };
};

const DIVERGED = [
  'git commit -m "one"',
  "git switch -c side",
  'git commit -m "side work"',
  "git switch main",
  'git commit -m "two"',
];

describe("timeline layout", () => {
  it("lays out an empty repository", () => {
    expect(layOut(startStory()).layout).toMatchObject({ commits: [], lanes: [0], columnCount: 0 });
  });

  it("keeps main on lane 0 and moves branches off it", () => {
    const { find } = layOut(startStory(DIVERGED));
    expect(find("two")[0]).toMatchObject({ lane: 0, column: 1, strand: "main" });
    expect(find("side work")[0]).toMatchObject({ lane: -1, column: 1, strand: "side" });
  });

  it("puts reset commits in the void", () => {
    const { layout, find } = layOut(runAll(startStory(DIVERGED), ["git reset --hard HEAD~1"]));
    expect(find("two")[0].isUnreachable).toBe(true);
    expect(layout.voidLanes).toContain(find("two")[0].lane);
  });

  it("shows rebased copies next to their unreachable originals", () => {
    const { find } = layOut(runAll(startStory(DIVERGED), ["git switch side", "git rebase main"]));
    expect(find("side work").map((commit) => commit.isUnreachable).sort()).toEqual([false, true]);
  });

  it("continues the main line with fetched commits", () => {
    const connected = startStory([
      'git commit -m "one"',
      "git remote add origin https://github.com/you/gitTimeline.git",
      "git push -u origin main",
    ]);
    const teammate = pushAsTeammate(connected, "main", "teammate", { path: "a", content: "b" });
    const { find } = layOut(runAll(teammate, ["git fetch"]));
    expect(find("teammate")[0]).toMatchObject({ lane: 0, isUnreachable: false });
  });

  it("never puts two commits in the same place", () => {
    const branches = Array.from({ length: 6 }, (_, position) => [
      `git switch -c branch-${position}`,
      `git commit -m "a${position}"`,
      `git commit -m "b${position}"`,
      "git switch main",
      `git commit -m "m${position}"`,
      ...(position % 2 ? [`git merge branch-${position}`] : []),
    ]).flat();
    const { layout } = layOut(
      runAll(startStory(['git commit -m "root"']), [
        ...branches,
        "git reset --hard HEAD~2",
        'git commit -m "new"',
      ]),
    );
    const places = layout.commits.map(({ lane, column }) => `${lane}:${column}`);
    expect(new Set(places).size).toBe(places.length);
  });
});
