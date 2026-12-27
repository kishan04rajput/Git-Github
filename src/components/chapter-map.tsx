"use client";

import Link from "next/link";
import { CHAPTERS } from "@/content/chapters";
import type { Chapter } from "@/content/types";
import { useCompletedChapters } from "@/progress/completed-chapters";
import { MAIN_COLOR } from "@/timeline/palette";

const SIDE_COLOR = "#ff8b6b";
const MAIN_X = 18;
const SIDE_X = 58;
const JOINT_HEIGHT = 72;

/** The table of contents, drawn as the Git graph it describes. */
export function ChapterMap() {
  const completedSlugs = useCompletedChapters();
  const firstSideIndex = CHAPTERS.findIndex(({ track }) => track === "rewriting");
  const chaptersBefore = CHAPTERS.slice(0, firstSideIndex);
  const sideChapters = CHAPTERS.filter(({ track }) => track === "rewriting");
  const chaptersAfter = CHAPTERS.slice(firstSideIndex + sideChapters.length);

  const renderChapter = (chapter: Chapter) => (
    <ChapterRow
      key={chapter.slug}
      chapter={chapter}
      isCompleted={completedSlugs.includes(chapter.slug)}
    />
  );

  return (
    <section id="chapters" className="scroll-mt-6 px-5 py-20 md:px-10 md:py-28">
      <h2 className="display text-[clamp(1.9rem,4.2vw,3.5rem)]">Fifteen chapters, one evening</h2>
      <p className="mt-4 max-w-[58ch] text-lg leading-relaxed text-ink-muted">
        Someone knocks at the door, and what happens next is up to you. Each chapter takes a few
        minutes and starts from its own timeline, so you can jump in anywhere.
      </p>

      <ol className="mt-12 max-w-5xl">
        {chaptersBefore.map(renderChapter)}
        <Joint kind="fork">
          Rewriting history is a side branch. Skip it for now if you like, and come back later.
        </Joint>
        {sideChapters.map(renderChapter)}
        <Joint kind="merge" />
        {chaptersAfter.map(renderChapter)}
      </ol>
    </section>
  );
}

function ChapterRow({ chapter, isCompleted }: { chapter: Chapter; isCompleted: boolean }) {
  const isSide = chapter.track === "rewriting";
  const knotX = isSide ? SIDE_X : MAIN_X;
  const color = isSide ? SIDE_COLOR : MAIN_COLOR;
  return (
    <li className="relative">
      <Rail x={MAIN_X} color={MAIN_COLOR} />
      {isSide && <Rail x={SIDE_X} color={SIDE_COLOR} />}
      <Link
        href={`/learn/${chapter.slug}`}
        className="group grid gap-x-10 gap-y-1 py-5 pl-24 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:items-baseline"
      >
        <span
          aria-hidden="true"
          className="absolute top-7 size-5 -translate-x-1/2 rounded-full border-[3px] border-field transition-transform group-hover:scale-125"
          style={{
            left: knotX,
            background: isCompleted ? color : "var(--color-field)",
            boxShadow: `0 0 0 2px ${color}`,
          }}
        />
        <span>
          <span className="display block text-2xl decoration-2 underline-offset-4 group-hover:underline">
            {chapter.title}
          </span>
          <span className="mt-1.5 block text-lg text-ink-muted">
            {chapter.summary}
            {isCompleted && <span className="text-relief"> Finished.</span>}
          </span>
        </span>
        <span className="flex flex-wrap gap-x-[1.5ch] font-mono text-[0.9375rem] leading-relaxed text-ink-muted">
          {chapter.commands.map((command, position) => (
            <span key={command} className="sm:whitespace-nowrap">
              {command}
              {position < chapter.commands.length - 1 && ","}
            </span>
          ))}
        </span>
      </Link>
    </li>
  );
}

function Rail({ x, color }: { x: number; color: string }) {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-y-0 w-[3px] -translate-x-1/2"
      style={{ left: x, background: color }}
    />
  );
}

function Joint({ kind, children }: { kind: "fork" | "merge"; children?: React.ReactNode }) {
  const [startX, endX] = kind === "fork" ? [MAIN_X, SIDE_X] : [SIDE_X, MAIN_X];
  const middle = JOINT_HEIGHT / 2;
  return (
    <li className="relative" style={{ minHeight: JOINT_HEIGHT }} role={children ? undefined : "presentation"}>
      <Rail x={MAIN_X} color={MAIN_COLOR} />
      <svg
        aria-hidden="true"
        width={SIDE_X + 4}
        height={JOINT_HEIGHT}
        className={`absolute left-0 ${kind === "fork" ? "bottom-0" : "top-0"}`}
      >
        <path
          d={`M${startX} 0C${startX} ${middle} ${endX} ${middle} ${endX} ${JOINT_HEIGHT}`}
          fill="none"
          stroke={SIDE_COLOR}
          strokeWidth="3"
        />
      </svg>
      {children && <p className="max-w-[58ch] py-5 pl-24 leading-relaxed">{children}</p>}
    </li>
  );
}
