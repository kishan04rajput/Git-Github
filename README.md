# gitTimeline

A website that teaches Git and GitHub by drawing every command as a living timeline. Commits are moments, branches are other versions of events, and commits you lose fall into the void, where the reflog can rescue them.

## What's inside

- **Fifteen chapters.** One short story from `git init` to improving somebody else's project from a fork. You type real commands, or let the site type them for you.
- **Eight challenges.** Make your timeline match a goal, in as few commands as you can. Any route counts.
- **A sandbox.** Free play from four starting points, including a merge conflict and a GitHub remote with a teammate who pushes.
- **A rewind slider.** In the sandbox, drag back through every change and watch the timeline undo itself, or carry on from an earlier moment.
- **A preview before you press Enter.** While you type, the timeline shows faintly what the command would do. For `git reset` it compares `--soft`, `--mixed` and `--hard`.
- **An editor for `git rebase -i`.** It opens the list of commits in the terminal, and the timeline shows what saving it would do.
- **A simulated Git.** Everything runs in the browser. Nothing touches the files on your computer or the real GitHub.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

Then open <http://localhost:3000>.

## Check it

```bash
npm run lint
npm run build
```

## How it works

| Folder | What it does |
| --- | --- |
| `src/git` | The simulated Git: `runCommand(repository, input)` returns a new repository and the terminal output. No React, no side effects. |
| `src/timeline` | Turns a repository into lanes (`layout.ts`), positions (`geometry.ts`) and canvas animation (`timeline-animator.ts`). |
| `src/content` | The chapters, challenges and sandbox scenarios, written as data. |
| `src/session` | Terminal, lesson, challenge and rewind state, and the command preview. |
| `src/progress` | Finished chapters and best challenge results, kept in the browser. |
| `src/components`, `src/app` | The interface and the pages. |

To add a chapter, add an entry to `src/content/chapters.ts`. To add a challenge, add one to `src/content/challenges.ts`: its goal is made by running its own answer.

Built with Next.js, React, TypeScript and Tailwind CSS.
