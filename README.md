# gitTimeline

A website that teaches Git and GitHub by drawing every command as a living timeline. Commits are moments, branches are other versions of events, and commits you lose fall into the void, where the reflog can rescue them.

## What's inside

- **Nine chapters.** One short story from `git init` to merging a pull request. You type real commands, or let the site type them for you.
- **A sandbox.** Free play from four starting points, including a merge conflict and a GitHub remote with a teammate who pushes.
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
npm test
npm run build && npm run test:e2e
```

The end-to-end tests use the Google Chrome installed on your computer.

## How it works

| Folder | What it does |
| --- | --- |
| `src/git` | The simulated Git: `runCommand(repository, input)` returns a new repository and the terminal output. No React, no side effects. |
| `src/timeline` | Turns a repository into lanes (`layout.ts`), positions (`geometry.ts`) and canvas animation (`timeline-animator.ts`). |
| `src/content` | The chapters and sandbox scenarios, written as data. |
| `src/session` | Terminal and lesson state. |
| `src/components`, `src/app` | The interface and the pages. |

To add a chapter, add an entry to `src/content/chapters.ts`. The tests play every chapter with its own solutions, so a step that cannot be solved fails `npm test`.

Built with Next.js, React, TypeScript, Tailwind CSS, Vitest and Playwright.
