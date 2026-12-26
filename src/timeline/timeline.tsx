"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ARRIVING_HEAD_KEY, getLabelKey, HEAD_KEY, measureTimeline } from "./geometry";
import { describeView, type GraphView } from "./graph-view";
import { layOutTimeline } from "./layout";
import { getStrandColor, VOID_COLOR } from "./palette";
import { TimelineAnimator } from "./timeline-animator";

interface TimelineProps {
  view: GraphView;
  /** Names this copy of the history, for example "Your timeline". */
  name: string;
  onSelectCommit?: (commitId: string) => void;
  className?: string;
}

/** Used until the browser has measured the real stage. */
const FALLBACK_STAGE = { width: 1200, height: 420 };

export function Timeline({ view, name, onSelectCommit, className = "" }: TimelineProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const animatorRef = useRef<TimelineAnimator | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number } | null>(null);

  const layout = useMemo(() => layOutTimeline(view), [view]);
  const geometry = useMemo(
    () => measureTimeline(view, layout, stageSize ?? FALLBACK_STAGE),
    [view, layout, stageSize],
  );

  useEffect(() => {
    const stage = stageRef.current!;
    // Rounding a fractional size up would overflow the stage and add scrollbars.
    const observer = new ResizeObserver(([{ contentRect }]) =>
      setStageSize({
        width: Math.floor(contentRect.width),
        height: Math.floor(contentRect.height),
      }),
    );
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const animator = new TimelineAnimator(
      stageRef.current!,
      canvasRef.current!,
      overlayRef.current!,
    );
    animatorRef.current = animator;
    return () => {
      animator.destroy();
      animatorRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!stageSize) return;
    animatorRef.current?.update({
      layout,
      geometry,
      headCommitId: view.head?.commitId ?? null,
      focusedCommitId: view.preview?.headCommitId ?? view.head?.commitId ?? null,
    });
  }, [layout, geometry, view, stageSize]);

  const captionStyle: CSSProperties = { width: geometry.columnWidth - 12 };

  return (
    <div
      ref={stageRef}
      role="group"
      aria-label={name}
      className={`timeline-stage relative overflow-auto overscroll-x-contain ${className}`}
    >
      <p className="sr-only">{describeView(view)}</p>
      <div
        className="relative"
        style={{ width: geometry.contentWidth, height: geometry.contentHeight }}
      >
        <div
          aria-hidden="true"
          className={`absolute inset-x-0 bottom-0 overflow-clip bg-field-deep transition-[height,opacity] duration-700 ${geometry.voidTop === null ? "opacity-0" : "opacity-100"}`}
          style={{
            height: geometry.voidTop === null ? 0 : geometry.contentHeight - geometry.voidTop,
          }}
        >
          <span className="sticky left-4 top-2 inline-block p-2 text-sm text-ink-muted">
            The void
          </span>
        </div>
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none sticky left-0 top-0 block"
          style={{
            width: stageSize?.width ?? "100%",
            height: stageSize?.height ?? "100%",
          }}
        />
        <div ref={overlayRef} className="absolute inset-0">
          {layout.commits.map((commit) => {
            const color = commit.isUnreachable
              ? VOID_COLOR
              : getStrandColor(layout.strandNames, commit.strand);
            const isHead = view.head?.commitId === commit.id;
            const isArriving = commit.change === "arriving";
            return (
              <button
                key={commit.id}
                type="button"
                data-timeline-key={commit.id}
                data-unreachable={commit.isUnreachable || undefined}
                data-change={commit.change ?? undefined}
                aria-hidden={isArriving || undefined}
                disabled={!onSelectCommit || isArriving}
                onClick={() => onSelectCommit?.(commit.id)}
                aria-label={`${commit.isUnreachable ? "Unreachable commit" : "Commit"}${view.hidesHashes ? "" : ` ${commit.id}`}: ${commit.message}${onSelectCommit ? ". Insert its hash into the terminal" : ""}`}
                className="commit group absolute left-0 top-0 opacity-0"
                style={{ "--strand": color } as CSSProperties}
              >
                <span className={`knot ${isHead ? "knot-head" : ""}`} />
                <span className="commit-caption" style={captionStyle}>
                  <span className="commit-message">{commit.message}</span>
                  {!view.hidesHashes && (
                    <span className="block font-mono text-xs text-ink-muted">{commit.id}</span>
                  )}
                </span>
              </button>
            );
          })}
          {view.labels.map((label) => {
            const strand = label.name.replace(/^origin\//, "");
            const isCurrent =
              label.kind === "branch" &&
              label.name === view.head?.branch &&
              label.change !== "arriving";
            return (
              <span
                key={getLabelKey(label)}
                data-timeline-key={getLabelKey(label)}
                data-change={label.change}
                className="pointer-events-none absolute left-0 top-0 opacity-0"
                style={{ "--strand": getStrandColor(layout.strandNames, strand) } as CSSProperties}
              >
                <span
                  className={`label ${isCurrent ? "label-current" : ""} ${label.kind === "branch" ? "" : "label-remote"}`}
                >
                  {label.name}
                </span>
              </span>
            );
          })}
          {view.head && (
            <span
              data-timeline-key={HEAD_KEY}
              className="pointer-events-none absolute left-0 top-0 opacity-0"
            >
              <span className="label label-head">HEAD</span>
            </span>
          )}
          {view.preview?.headCommitId && (
            <span
              data-timeline-key={ARRIVING_HEAD_KEY}
              data-change="arriving"
              className="pointer-events-none absolute left-0 top-0 opacity-0"
            >
              <span className="label label-head">HEAD</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
