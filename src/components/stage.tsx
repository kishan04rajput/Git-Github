"use client";

import { useMemo } from "react";
import type { Repository } from "@/git/types";
import { createLocalView, createRemoteView, type GraphView } from "@/timeline/graph-view";
import { createPreviewView } from "@/timeline/preview-view";
import { Timeline } from "@/timeline/timeline";
import { ChangesTray } from "./changes-tray";

interface StageProps {
  repository: Repository;
  /** The repository after the command in the prompt, drawn as ghosts. */
  previewedRepository?: Repository;
  onSelectCommit: (commitId: string) => void;
  className?: string;
}

const withPreview = (view: GraphView, nextView: GraphView | null | undefined) =>
  nextView ? createPreviewView(view, nextView) : view;

/** Your timeline, joined by GitHub's copy as soon as a remote is connected. */
export function Stage({
  repository,
  previewedRepository,
  onSelectCommit,
  className = "",
}: StageProps) {
  const localView = useMemo(
    () => withPreview(createLocalView(repository), previewedRepository && createLocalView(previewedRepository)),
    [repository, previewedRepository],
  );
  const remoteView = useMemo(() => {
    const view = createRemoteView(repository);
    return view && withPreview(view, previewedRepository && createRemoteView(previewedRepository));
  }, [repository, previewedRepository]);

  return (
    <div className={`flex flex-col ${className}`}>
      {remoteView && (
        <section className="relative min-h-0 flex-[4] border-b border-line bg-field-raised">
          <div className="pointer-events-none absolute inset-x-5 top-3 z-10 flex flex-wrap items-start justify-between gap-2 md:inset-x-10">
            <h2 className="font-semibold">GitHub</h2>
            <ul className="flex flex-col items-end gap-1 text-sm">
              {repository.remote?.pullRequests.map(({ number, title, state }) => (
                <li
                  key={number}
                  className={`rounded px-2.5 py-1 ${state === "open" ? "bg-relief text-field-deep" : "bg-field-deep text-ink"}`}
                >
                  <span className="font-semibold">
                    {state === "open" ? "Open" : "Merged"} #{number}
                  </span>{" "}
                  {title}
                </li>
              ))}
            </ul>
          </div>
          <Timeline
            view={remoteView}
            name="Timeline on GitHub"
            onSelectCommit={onSelectCommit}
            className="h-full"
          />
        </section>
      )}
      <section className="relative flex min-h-0 flex-[5] flex-col">
        {remoteView && (
          <h2 className="pointer-events-none absolute left-5 top-3 z-10 font-semibold md:left-10">
            Your machine
          </h2>
        )}
        <Timeline
          view={localView}
          name="Your timeline"
          onSelectCommit={onSelectCommit}
          className="min-h-0 flex-1"
        />
        <ChangesTray
          repository={repository}
          className={`border-t border-line px-5 py-2 md:px-10 lg:pointer-events-none lg:absolute lg:left-8 lg:z-10 lg:max-w-md lg:rounded-md lg:border-0 lg:bg-field/90 lg:px-2 lg:py-1 ${remoteView ? "lg:top-9" : "lg:top-3"}`}
        />
      </section>
    </div>
  );
}
