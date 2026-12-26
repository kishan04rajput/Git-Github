"use client";

import { useMemo, useState } from "react";
import type { RemoteRepository, Repository } from "@/git/types";
import {
  createGoalView,
  createLocalView,
  createRemoteView,
  type GraphView,
} from "@/timeline/graph-view";
import { createPreviewView } from "@/timeline/preview-view";
import { Timeline } from "@/timeline/timeline";
import { ChangesTray } from "./changes-tray";

interface StageProps {
  repository: Repository;
  /** The repository after the command in the prompt, drawn as ghosts. */
  previewedRepository?: Repository;
  /** What a challenge asks for. Takes the place of GitHub's copy. */
  goal?: Repository;
  onSelectCommit: (commitId: string) => void;
  className?: string;
}

const withPreview = (view: GraphView, nextView: GraphView | null | undefined) =>
  nextView ? createPreviewView(view, nextView) : view;

const HEADING_CLASSES = "pointer-events-none absolute left-5 top-3 z-10 md:left-10";

/** Your timeline, joined by a goal, or by GitHub's copy as soon as a remote is connected. */
export function Stage({
  repository,
  previewedRepository,
  goal,
  onSelectCommit,
  className = "",
}: StageProps) {
  const localView = useMemo(
    () => withPreview(createLocalView(repository), previewedRepository && createLocalView(previewedRepository)),
    [repository, previewedRepository],
  );
  const goalView = useMemo(() => goal && createGoalView(goal), [goal]);
  const { remote, original } = repository;
  const hasUpperView = goal !== undefined || remote !== null;

  return (
    <div className={`flex flex-col ${className}`}>
      {hasUpperView && (
        <div className="min-h-0 flex-[4] border-b border-line bg-field-raised">
          {goalView ? (
            <section className="relative h-full">
              <h2 className={`${HEADING_CLASSES} font-semibold`}>Goal</h2>
              <Timeline view={goalView} name="The goal" className="h-full" />
            </section>
          ) : original && remote ? (
            <Fork
              original={original}
              fork={remote}
              previewedRepository={previewedRepository}
              onSelectCommit={onSelectCommit}
            />
          ) : (
            remote && (
              <GitHubCopy
                title="GitHub"
                name="Timeline on GitHub"
                remote={remote}
                previewedRemote={previewedRepository?.remote}
                onSelectCommit={onSelectCommit}
                className="h-full"
              />
            )
          )}
        </div>
      )}
      <section className="relative flex min-h-0 flex-[5] flex-col">
        {hasUpperView && (
          <h2 className={`${HEADING_CLASSES} font-semibold`}>{goal ? "Yours" : "Your machine"}</h2>
        )}
        <Timeline
          view={localView}
          name="Your timeline"
          onSelectCommit={onSelectCommit}
          className="min-h-0 flex-1"
        />
        <ChangesTray
          repository={repository}
          className={`border-t border-line px-5 py-2 md:px-10 lg:pointer-events-none lg:absolute lg:left-8 lg:z-10 lg:max-w-md lg:rounded-md lg:border-0 lg:bg-field/90 lg:px-2 lg:py-1 ${hasUpperView ? "lg:top-9" : "lg:top-3"}`}
        />
      </section>
    </div>
  );
}

interface ForkProps {
  original: RemoteRepository;
  fork: RemoteRepository;
  previewedRepository?: Repository;
  onSelectCommit: (commitId: string) => void;
}

/** The original and your fork: next to each other on computers, one at a time on phones. */
function Fork({ original, fork, previewedRepository, onSelectCommit }: ForkProps) {
  const [shown, setShown] = useState({ copy: "original", original, fork });
  // Phones show the copy that changed last.
  if (shown.original !== original || shown.fork !== fork) {
    setShown({ copy: shown.fork !== fork ? "fork" : "original", original, fork });
  }
  const copies = [
    {
      key: "original",
      title: "The original",
      name: "Timeline of the original on GitHub",
      remote: original,
      previewedRemote: previewedRepository?.original,
    },
    {
      key: "fork",
      title: "Your fork",
      name: "Timeline of your fork on GitHub",
      remote: fork,
      previewedRemote: previewedRepository?.remote,
    },
  ];

  return (
    <div className="relative h-full lg:grid lg:grid-cols-2 lg:grid-rows-1 lg:divide-x lg:divide-line">
      <div className="absolute left-5 top-2 z-10 flex gap-4 md:left-10 lg:hidden">
        {copies.map(({ key, title }) => (
          <button
            key={key}
            type="button"
            aria-pressed={shown.copy === key}
            onClick={() => setShown({ ...shown, copy: key })}
            className="border-b-2 border-transparent py-1 text-ink-muted aria-pressed:border-gold aria-pressed:font-semibold aria-pressed:text-ink"
          >
            {title}
          </button>
        ))}
      </div>
      {copies.map(({ key, ...copy }) => (
        <GitHubCopy
          key={key}
          {...copy}
          onSelectCommit={onSelectCommit}
          sharesHeading
          className={`h-full min-w-0 ${shown.copy === key ? "" : "max-lg:hidden"}`}
        />
      ))}
    </div>
  );
}

interface GitHubCopyProps {
  title: string;
  /** Names the timeline for people who can't see it. */
  name: string;
  remote: RemoteRepository;
  previewedRemote?: RemoteRepository | null;
  onSelectCommit: (commitId: string) => void;
  /** Phones name both copies in one place, which leaves little room for anything else. */
  sharesHeading?: boolean;
  className?: string;
}

function GitHubCopy({
  title,
  name,
  remote,
  previewedRemote,
  onSelectCommit,
  sharesHeading = false,
  className = "",
}: GitHubCopyProps) {
  const hiddenOnPhones = sharesHeading ? "max-lg:sr-only" : "";
  const view = useMemo(
    () => withPreview(createRemoteView(remote), previewedRemote && createRemoteView(previewedRemote)),
    [remote, previewedRemote],
  );

  return (
    <section className={`relative ${className}`}>
      <div className="pointer-events-none absolute inset-x-5 top-3 z-10 flex flex-wrap items-start justify-between gap-2 md:inset-x-10">
        <h2 className={`font-semibold ${hiddenOnPhones}`}>{title}</h2>
        <ul className="ml-auto flex flex-col items-end gap-1 text-sm">
          {remote.pullRequests.map(({ number, title: pullRequestTitle, state }) => (
            <li
              key={number}
              className={`rounded px-2.5 py-1 ${state === "open" ? "bg-relief text-field-deep" : "bg-field-deep text-ink"}`}
            >
              <span className="font-semibold">
                {state === "open" ? "Open" : "Merged"} #{number}
              </span>{" "}
              <span className={hiddenOnPhones}>{pullRequestTitle}</span>
            </li>
          ))}
        </ul>
      </div>
      <Timeline view={view} name={name} onSelectCommit={onSelectCommit} className="h-full" />
    </section>
  );
}
