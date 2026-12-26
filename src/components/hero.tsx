"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { createRepository } from "@/git/repository";
import {
  createSession,
  describeLocation,
  submitCommand,
  type TerminalSession,
} from "@/session/terminal-session";
import { suggestCommands } from "@/session/suggest-commands";
import { focusOnDesktop, useTypist } from "@/session/use-typist";
import { createLocalView } from "@/timeline/graph-view";
import { Timeline } from "@/timeline/timeline";

const OPENING_COMMANDS = [
  'git commit -m "Light the lamp"',
  "git switch -c what-if",
  'git commit -m "Open the door"',
  "git switch main",
  'git commit -m "Stay very quiet"',
  "git merge what-if",
];
const OPENING_DELAY = 900;

const createOpeningSession = () =>
  createSession(createRepository({ isInitialized: true, stagesChangesAutomatically: true }));

/** The demo has no room for an editor, so nothing here may open one. */
function submitToDemo(session: TerminalSession, input: string): TerminalSession {
  const nextSession = submitCommand(session, input);
  if (!nextSession.repository.editor) return nextSession;
  const lastEntry = nextSession.entries.at(-1)!;
  return {
    ...nextSession,
    repository: session.repository,
    entries: [
      ...session.entries,
      {
        ...lastEntry,
        output: [{ text: "This one opens an editor. Try it in the sandbox.", tone: "plain" }],
      },
    ],
  };
}

export function Hero() {
  const [session, submit] = useReducer(submitToDemo, null, createOpeningSession);
  const inputRef = useRef<HTMLInputElement>(null);
  const { input, isTyping, changeInput, insertWord, typeCommands, stopTyping } = useTypist(submit);
  const { repository } = session;
  const view = useMemo(() => createLocalView(repository), [repository]);
  const lastEntry = session.entries.at(-1);

  useEffect(() => {
    const timer = setTimeout(() => typeCommands(OPENING_COMMANDS), OPENING_DELAY);
    const cancelOpening = () => clearTimeout(timer);
    // Touching the prompt before the opening starts means the person wants to drive.
    const prompt = inputRef.current;
    prompt?.addEventListener("focus", cancelOpening, { once: true });
    return () => {
      cancelOpening();
      prompt?.removeEventListener("focus", cancelOpening);
    };
  }, [typeCommands]);

  const run = useCallback(
    (command: string) => {
      stopTyping();
      if (command.trim() !== "") submit(command);
      changeInput("");
    },
    [changeInput, stopTyping],
  );

  return (
    <section>
      <div className="px-5 pb-6 pt-5 md:px-10 md:pt-8">
        <h1 className="display text-[clamp(2.6rem,12vw,4.5rem)] md:whitespace-nowrap md:text-[5.5vw]">
          Learn Git by splitting time
        </h1>
        <p className="mt-4 max-w-[62ch] text-lg leading-relaxed text-ink-muted">
          Every commit is a moment. Every branch is another version of events. Type real commands
          and watch what they do to the timeline.
        </p>
      </div>

      <Timeline
        view={view}
        name="Demo timeline"
        onSelectCommit={(commitId) => {
          insertWord(commitId);
          focusOnDesktop(inputRef.current);
        }}
        className="h-[44dvh] min-h-[330px] border-y border-line"
      />

      <div className="bg-field-deep px-5 py-5 md:px-10">
        <form
          className="flex max-w-4xl items-center gap-3 font-mono"
          onSubmit={(event) => {
            event.preventDefault();
            run(input);
          }}
        >
          <label htmlFor="hero-input" className="shrink-0 text-gold">
            <span className="hidden text-ink-muted sm:inline">{describeLocation(repository)} </span>$
            <span className="sr-only">Type a Git command</span>
          </label>
          <input
            id="hero-input"
            ref={inputRef}
            value={input}
            onChange={(event) => changeInput(event.target.value)}
            onFocus={stopTyping}
            placeholder={isTyping ? "" : "Type a Git command"}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            className="min-w-0 flex-1 bg-transparent py-2 text-base caret-gold outline-none placeholder:text-ink-muted md:text-lg"
          />
          <button type="submit" className="button button-primary font-sans">
            Run
          </button>
        </form>
        <p
          aria-live="polite"
          className={`min-h-6 truncate font-mono text-sm ${lastEntry?.output[0]?.tone === "error" ? "text-alarm" : "text-ink-muted"}`}
        >
          {lastEntry?.output[0]?.text}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestCommands(repository).map((command) => (
            <button
              key={command}
              type="button"
              className="command-chip"
              onClick={() => run(command)}
            >
              {command}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
