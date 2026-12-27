"use client";

import Link from "next/link";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { CHAPTERS, findChapter } from "@/content/chapters";
import type { Chapter } from "@/content/types";
import { markChapterCompleted } from "@/progress/completed-chapters";
import { startLesson, updateLesson, type LessonAction, type LessonSession } from "@/session/lesson-session";
import { describeLocation } from "@/session/terminal-session";
import { useCommandPreview } from "@/session/use-command-preview";
import { focusOnDesktop, revealPrompt, useTypist } from "@/session/use-typist";
import { RichText } from "./rich-text";
import { Stage } from "./stage";
import { Terminal, type TerminalInput } from "./terminal";

export function LessonPlayer({ slug }: { slug: string }) {
  const chapter = findChapter(slug)!;
  const [session, dispatch] = useReducer(
    (current: LessonSession, action: LessonAction) => updateLesson(chapter, current, action),
    chapter,
    startLesson,
  );
  /** A new key replays the opening of the timeline after a restart. */
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<TerminalInput>(null);
  const storyStartRef = useRef<HTMLDivElement>(null);
  const storyEndRef = useRef<HTMLDivElement>(null);

  const { repository } = session.terminal;
  const submit = useCallback((input: string) => dispatch({ type: "submit", input }), []);
  const { input, isTyping, changeInput, insertWord, typeCommands, stopTyping } = useTypist(
    submit,
    repository.editor,
  );
  const step = chapter.steps[session.stepIndex];
  const preview = useCommandPreview(repository, isTyping ? "" : input);

  // Buttons disappear when a step changes state, so focus goes back to the prompt.
  useEffect(
    () => focusOnDesktop(inputRef.current),
    [session.stepIndex, session.isStepComplete, session.isFinished, attempt],
  );
  useEffect(() => {
    if (session.stepIndex === 0 && attempt === 0) return;
    storyStartRef.current!.scrollIntoView({ block: "nearest" });
  }, [session.stepIndex, session.isFinished, attempt]);
  useEffect(() => {
    if (session.isStepComplete) storyEndRef.current?.scrollIntoView({ block: "end" });
  }, [session.isStepComplete]);
  useEffect(() => {
    if (session.isFinished) markChapterCompleted(chapter.slug);
  }, [session.isFinished, chapter.slug]);

  const restart = () => {
    changeInput("");
    dispatch({ type: "restart" });
    setAttempt((current) => current + 1);
  };

  return (
    <main
      className={`lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)] ${repository.remote ? "lg:grid-rows-[minmax(280px,1.7fr)_minmax(290px,1fr)]" : "lg:grid-rows-[minmax(280px,1.2fr)_minmax(290px,1fr)]"}`}
    >
      <Stage
        key={attempt}
        repository={repository}
        previewedRepository={preview?.repository}
        onSelectCommit={(commitId) => {
          insertWord(commitId);
          revealPrompt(inputRef.current);
        }}
        className={`sticky top-0 z-20 border-y border-line bg-field lg:static lg:h-auto ${repository.remote ? "h-[58dvh]" : "h-[42dvh]"}`}
      />
      <div className="lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section
          aria-label="Story"
          className="px-5 py-6 md:px-10 lg:min-h-0 lg:overflow-y-auto"
        >
          <div
            ref={storyStartRef}
            className="mb-4 flex scroll-mt-6 flex-wrap items-baseline justify-between gap-x-6 gap-y-1"
          >
            <h1 className="display text-2xl">{chapter.title}</h1>
            <p className="text-ink-muted">
              {session.isFinished
                ? "Finished"
                : `Step ${session.stepIndex + 1} of ${chapter.steps.length}`}
            </p>
          </div>

          {session.isFinished ? (
            <ChapterSummary chapter={chapter} onRestart={restart} />
          ) : (
            <div className="max-w-[62ch] text-lg leading-relaxed">
              <p>
                <RichText text={step.story} />
              </p>
              <p className="mt-3 font-semibold text-gold">
                <RichText text={step.task} />
              </p>
              <div aria-live="polite">
                {session.isStepComplete && (
                  <p className="mt-3">
                    <RichText text={step.outcome} />
                  </p>
                )}
              </div>
              <div ref={storyEndRef} className="mt-5 flex scroll-my-6 flex-wrap gap-3 text-base">
                {session.isStepComplete ? (
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => {
                      stopTyping();
                      dispatch({ type: "continue" });
                    }}
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button"
                    disabled={isTyping}
                    onClick={() => typeCommands(step.getSolution(repository))}
                  >
                    Type it for me
                  </button>
                )}
                {session.terminal.commandCount > 0 && (
                  <button type="button" className="button border-transparent" onClick={restart}>
                    Start over
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
        <Terminal
          entries={session.terminal.entries}
          location={describeLocation(repository)}
          editor={repository.editor}
          input={input}
          inputRef={inputRef}
          onInputChange={changeInput}
          onSubmit={(submittedInput) => {
            stopTyping();
            submit(submittedInput);
            if (!repository.editor) changeInput("");
          }}
          preview={preview}
          greeting="Type your command here and press Enter."
          className="min-h-72 lg:min-h-0"
        />
      </div>
    </main>
  );
}

function ChapterSummary({ chapter, onRestart }: { chapter: Chapter; onRestart: () => void }) {
  const nextChapter = CHAPTERS[CHAPTERS.indexOf(chapter) + 1];
  return (
    <div className="max-w-[62ch]">
      <dl className="divide-y divide-line border-y border-line">
        {chapter.lessons.map(({ command, meaning }) => (
          <div key={command} className="grid gap-x-6 py-2.5 sm:grid-cols-2">
            <dt className="font-mono text-gold">{command}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link
          href={nextChapter ? `/learn/${nextChapter.slug}` : "/sandbox"}
          className="button button-primary"
        >
          {nextChapter ? `Next: ${nextChapter.title}` : "Play in the sandbox"}
        </Link>
        <button type="button" className="button" onClick={onRestart}>
          Start over
        </button>
      </div>
    </div>
  );
}
