"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { CHALLENGES, findChallenge } from "@/content/challenges";
import type { Challenge } from "@/content/types";
import { saveChallengeResult } from "@/progress/solved-challenges";
import {
  countShortestAnswer,
  createGoal,
  describeCommandCount,
  startChallenge,
  updateChallenge,
  type ChallengeAction,
  type ChallengeSession,
} from "@/session/challenge-session";
import { describeDifferences } from "@/session/compare-repositories";
import { describeLocation } from "@/session/terminal-session";
import { focusOnDesktop, revealPrompt, useTypist } from "@/session/use-typist";
import { RichText } from "./rich-text";
import { Stage } from "./stage";
import { Terminal, type TerminalInput } from "./terminal";

export function ChallengePlayer({ slug }: { slug: string }) {
  const challenge = findChallenge(slug)!;
  const [session, dispatch] = useReducer(
    (current: ChallengeSession, action: ChallengeAction) =>
      updateChallenge(challenge, current, action),
    challenge,
    startChallenge,
  );
  /** A new key replays the opening of the timeline after a restart. */
  const [attempt, setAttempt] = useState(0);
  const [isHintShown, setIsHintShown] = useState(false);
  const inputRef = useRef<TerminalInput>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const submit = useCallback((input: string) => dispatch({ type: "submit", input }), []);
  const { repository, entries } = session.terminal;
  const { input, isTyping, changeInput, insertWord, typeCommands, stopTyping } = useTypist(
    submit,
    repository.editor,
  );
  const { solvedIn, isAnswerShown } = session;
  const goal = useMemo(() => createGoal(challenge), [challenge]);
  const differences = useMemo(() => describeDifferences(repository, goal), [repository, goal]);

  // Buttons disappear when the goal is reached, so focus goes back to the prompt.
  useEffect(() => focusOnDesktop(inputRef.current), [solvedIn, attempt]);
  useEffect(() => {
    if (solvedIn !== null) resultRef.current?.scrollIntoView({ block: "end" });
  }, [solvedIn]);
  useEffect(() => {
    if (solvedIn !== null && !isAnswerShown) saveChallengeResult(challenge.slug, solvedIn);
  }, [solvedIn, isAnswerShown, challenge.slug]);

  const startOver = (type: "restart" | "show-answer") => {
    changeInput("");
    dispatch({ type });
    setAttempt((current) => current + 1);
  };

  return (
    <main className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)] lg:grid-rows-[minmax(280px,1.25fr)_minmax(290px,1fr)]">
      <Stage
        key={attempt}
        repository={repository}
        goal={goal}
        onSelectCommit={(commitId) => {
          insertWord(commitId);
          revealPrompt(inputRef.current);
        }}
        className="sticky top-0 z-20 h-[58dvh] border-y border-line bg-field lg:static lg:h-auto"
      />
      <div className="lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section
          aria-label="Challenge"
          className="px-5 py-6 md:px-10 lg:min-h-0 lg:overflow-y-auto"
        >
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h1 className="display text-2xl">{challenge.title}</h1>
            <p className="text-ink-muted">
              {solvedIn === null
                ? `${describeCommandCount(session.changeCount)} so far`
                : isAnswerShown
                  ? "Answer shown"
                  : "Solved"}
            </p>
          </div>

          <div className="max-w-[62ch] text-lg leading-relaxed">
            <p>
              <RichText text={challenge.brief} />
            </p>
            <div aria-live="polite" className="mt-4">
              {solvedIn === null ? (
                <>
                  <h2 className="font-semibold text-gold">Not there yet</h2>
                  <ul className="mt-1 list-disc space-y-1 pl-5 marker:text-gold">
                    {differences.map((difference) => (
                      <li key={difference}>
                        <RichText text={difference} />
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="font-semibold text-relief">
                  {describeResult(challenge, solvedIn, isAnswerShown)}
                </p>
              )}
            </div>
            {isHintShown && solvedIn === null && (
              <p className="mt-4 border-t border-line pt-4 text-ink-muted">
                <RichText text={challenge.hint} />
              </p>
            )}
            <div ref={resultRef} className="mt-5 flex scroll-my-6 flex-wrap gap-3 text-base">
              {solvedIn === null ? (
                <>
                  {!isHintShown && (
                    <button type="button" className="button" onClick={() => setIsHintShown(true)}>
                      Give me a hint
                    </button>
                  )}
                  <button
                    type="button"
                    className="button"
                    disabled={isTyping}
                    onClick={() => {
                      startOver("show-answer");
                      typeCommands(challenge.getSolution(challenge.createRepository()));
                    }}
                  >
                    Show the answer
                  </button>
                </>
              ) : (
                <NextChallengeLink challenge={challenge} />
              )}
              {session.terminal.commandCount > 0 && (
                <button
                  type="button"
                  className="button border-transparent"
                  onClick={() => startOver("restart")}
                >
                  Start over
                </button>
              )}
            </div>
          </div>
        </section>
        <Terminal
          entries={entries}
          location={describeLocation(repository)}
          editor={repository.editor}
          input={input}
          inputRef={inputRef}
          onInputChange={changeInput}
          onSubmit={(submittedInput) => {
            stopTyping();
            if (repository.editor || submittedInput.trim() !== "") submit(submittedInput);
            if (!repository.editor) changeInput("");
          }}
          greeting="Any command goes. Only the ones that change something count."
          className="min-h-72 lg:min-h-0"
        />
      </div>
    </main>
  );
}

function describeResult(challenge: Challenge, solvedIn: number, isAnswerShown: boolean): string {
  const shortestCount = countShortestAnswer(challenge);
  if (isAnswerShown) {
    return `That's the shortest answer we know: ${describeCommandCount(shortestCount)}. Start over to try it yourself.`;
  }
  return solvedIn <= shortestCount
    ? `Solved in ${describeCommandCount(solvedIn)}. We don't know a shorter answer.`
    : `Solved in ${describeCommandCount(solvedIn)}. It can be done in ${shortestCount}.`;
}

function NextChallengeLink({ challenge }: { challenge: Challenge }) {
  const nextChallenge = CHALLENGES[CHALLENGES.indexOf(challenge) + 1];
  return (
    <Link
      href={nextChallenge ? `/challenges/${nextChallenge.slug}` : "/challenges"}
      className="button button-primary"
    >
      {nextChallenge ? `Next: ${nextChallenge.title}` : "Back to all challenges"}
    </Link>
  );
}
