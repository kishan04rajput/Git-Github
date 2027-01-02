# Challenge Roadmap (0% → 100%)

Tracks the daily progression of challenges in `src/content/challenges.ts`, ordered from most-used beginner Git commands to less-used advanced topics. Each daily run appends the next unchecked item strictly to the bottom of `CHALLENGES` and marks it done here.

## Completed (existing order, beginner → advanced)
- [x] `start-a-repository` — Initialize a repository (`git init`) *(added 2026-12-29)*
- [x] `take-it-back` — Undo a commit safely (`git revert HEAD~1`)
- [x] `only-the-good-one` — Copy one commit and drop a branch (`git cherry-pick`, `git branch -D`)
- [x] `on-the-wrong-branch` — Move commits off `main` (`git branch`, `git reset --hard`)
- [x] `the-lost-branch` — Rescue a deleted branch (`git branch <name> <commit>`)
- [x] `one-door-two-colors` — Resolve a merge conflict (`git merge`, edit, `git commit -am`)
- [x] `a-straight-line` — Rebase and fast-forward merge (`git rebase`, `git switch`, `git merge`)
- [x] `three-into-one` — Squash/fixup commits (`git rebase -i`)
- [x] `cut-out-the-middle` — Drop a middle commit (`git rebase -i`)

## Upcoming (append one per day to the bottom of `CHALLENGES`)

### Core Daily Workflow (0% → 30%)
- [x] `first-commit` — Stage and record your first commit (`git add`, `git commit`) *(added 2026-12-30)*
- [x] `stage-only-what-belongs` — Stage specific files and leave scratch files out (`git add <file>`, `git status`) *(added 2026-12-31)*
- [x] `unstage-a-mistake` — Unstage a file without losing edits (`git restore --staged`) *(added 2027-01-01)*
- [x] `discard-local-edits` — Throw away unwanted working-tree changes (`git restore`) *(added 2027-01-02)*
- [ ] `clean-up-branches` — Create, switch, and safely delete a merged branch (`git switch -c`, `git merge`, `git branch -d`)
- [ ] `fast-forward-catch-up` — Fast-forward `main` to a feature branch (`git merge`)

### Everyday History & Collaboration (30% → 60%)
- [ ] `stash-and-switch` — Stash unfinished work, fix a branch, then pop it back (`git stash`, `git stash pop`) *(extend `describeDifferences` for stashes if needed)*
- [ ] `release-tag` — Tag a release commit (`git tag`) *(extend `describeDifferences` for tags if needed)*
- [ ] `amend-last-commit` — Fix the latest commit cleanly (`git commit --amend`)
- [ ] `soft-reset-recommit` — Undo a commit while keeping changes staged (`git reset --soft`)
- [ ] `mixed-reset-restage` — Uncommit and unstage without losing edits (`git reset --mixed`)
- [ ] `fetch-and-merge` — Pull down a teammate's commits (`git fetch`, `git merge`)
- [ ] `push-a-branch` — Publish a local branch to `origin` (`git push`)
- [ ] `sync-after-rewrite` — Recover from a diverged remote branch (`git pull --rebase` / `git fetch` + `git rebase`)
- [ ] `open-and-merge-pr` — Full GitHub PR cycle (`gh pr create`, `gh pr merge`) *(extend `describeDifferences` for PR state if needed)*

### Intermediate & Power-User Git (60% → 85%)
- [ ] `detached-head-branch` — Save commits made in detached HEAD (`git switch -c`)
- [ ] `reword-old-commit` — Reword an earlier commit message (`git rebase -i` reword)
- [ ] `reorder-commits` — Reorder commits safely (`git rebase -i`)
- [ ] `cherry-pick-range` — Bring a sequence of commits onto `main` (`git cherry-pick`)
- [ ] `revert-merge-commit` — Undo a merge commit cleanly (`git revert -m`) *(extend simulator if needed)*
- [ ] `rebase-onto` — Transplant a branch onto a different base (`git rebase --onto`) *(extend simulator if needed)*
- [ ] `clean-untracked-files` — Remove untracked clutter (`git clean -fd`) *(add `git clean` to simulator)*

### Advanced & Specialized Git (85% → 100%)
- [ ] `find-the-bad-commit` — Binary-search history for a regression (`git bisect`) *(add `git bisect` to simulator)*
- [ ] `annotate-a-line` — Find who changed a line (`git blame`) *(add `git blame` to simulator)*
- [ ] `temporary-worktree` — Work on two branches simultaneously (`git worktree`) *(add `git worktree` to simulator)*
- [ ] `remove-tracked-ignore` — Stop tracking an already-committed file (`git rm --cached`) *(add `git rm` to simulator)*
- [ ] `save-binary-patch` — Export and apply a commit patch (`git format-patch`, `git apply`) *(add commands to simulator)*
- [ ] `inspect-git-objects` — Read commit/tree objects directly (`git cat-file -p`) *(add `git cat-file` to simulator)*
