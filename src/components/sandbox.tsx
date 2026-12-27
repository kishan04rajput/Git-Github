"use client";

import { useCallback, useReducer, useRef, useState } from "react";
import {
  COMMAND_REFERENCE,
  createScenarioRepository,
  SANDBOX_SCENARIOS,
  type SandboxScenario,
} from "@/content/sandbox-scenarios";
import { pushAsTeammate } from "@/git/remote-commands";
import {
  addMoment,
  getShownSession,
  startHistory,
  submitToHistory,
  type SandboxHistory,
} from "@/session/sandbox-history";
import { describeLocation } from "@/session/terminal-session";
import { useCommandPreview } from "@/session/use-command-preview";
import { focusOnDesktop, revealPrompt, useTypist } from "@/session/use-typist";
import { RewindSlider } from "./rewind-slider";
import { Stage } from "./stage";
import { Terminal, type TerminalInput } from "./terminal";

type SandboxAction =
  | { type: "submit"; input: string }
  | { type: "load"; scenario: SandboxScenario }
  | { type: "teammate-push" }
  | { type: "rewind"; position: number };

const startScenario = (scenario: SandboxScenario) =>
  startHistory(createScenarioRepository(scenario));

function updateSandbox(history: SandboxHistory, action: SandboxAction): SandboxHistory {
  switch (action.type) {
    case "submit":
      return submitToHistory(history, action.input);
    case "load":
      return startScenario(action.scenario);
    case "teammate-push": {
      const session = getShownSession(history);
      const { repository } = session;
      const commitNumber = repository.sequence + 1;
      const nextRepository = pushAsTeammate(
        repository,
        "main",
        `Teammate's change ${commitNumber}`,
        { path: `teammate-${commitNumber}.txt`, content: "Written by someone else." },
      );
      return addMoment(history, {
        session: { ...session, repository: nextRepository },
        command: null,
      });
    }
    case "rewind":
      return { ...history, position: action.position };
  }
}

export function Sandbox() {
  const [history, dispatch] = useReducer(updateSandbox, SANDBOX_SCENARIOS[0], startScenario);
  const [scenarioName, setScenarioName] = useState(SANDBOX_SCENARIOS[0].name);
  /** A new key replays the opening of the timeline after loading a scenario. */
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<TerminalInput>(null);
  const submit = useCallback((input: string) => dispatch({ type: "submit", input }), []);
  const { repository, entries } = getShownSession(history);
  const { input, changeInput, insertWord } = useTypist(submit, repository.editor);
  const lastPosition = history.moments.length - 1;
  const rewoundCount = lastPosition - history.position;
  const preview = useCommandPreview(repository, input);

  const fillPrompt = (command: string) => {
    changeInput(command);
    revealPrompt(inputRef.current);
  };

  return (
    <main className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)] lg:grid-rows-[minmax(280px,1.3fr)_minmax(290px,1fr)]">
      <h1 className="sr-only">Sandbox</h1>
      <div
        className={`sticky top-0 z-20 flex flex-col border-y border-line bg-field lg:static lg:h-auto lg:min-h-0 ${repository.remote ? "h-[58dvh]" : "h-[42dvh]"}`}
      >
        <Stage
          key={attempt}
          repository={repository}
          previewedRepository={preview?.repository}
          onSelectCommit={(commitId) => {
            insertWord(commitId);
            revealPrompt(inputRef.current);
          }}
          className="min-h-0 flex-1"
        />
        {lastPosition > 0 && (
          <RewindSlider
            history={history}
            onRewind={(position) => dispatch({ type: "rewind", position })}
            onReturn={() => {
              dispatch({ type: "rewind", position: lastPosition });
              focusOnDesktop(inputRef.current);
            }}
          />
        )}
      </div>
      <div className="lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <Terminal
          entries={entries}
          location={describeLocation(repository)}
          editor={repository.editor}
          input={input}
          inputRef={inputRef}
          onInputChange={changeInput}
          onSubmit={(submittedInput) => {
            if (repository.editor || submittedInput.trim() !== "") submit(submittedInput);
            if (!repository.editor) changeInput("");
          }}
          preview={preview}
          notice={
            rewoundCount > 0
              ? `You rewound ${rewoundCount === 1 ? "1 change" : `${rewoundCount} changes`}. Change anything here, and ${rewoundCount === 1 ? "it's" : "they're"} gone for good.`
              : undefined
          }
          greeting="No tasks here. Type help to see every command, or pick one from the list."
          className="min-h-64 lg:min-h-0"
        />
        <section
          aria-label="Scenarios and commands"
          className="px-5 py-6 md:px-10 lg:min-h-0 lg:overflow-y-auto lg:px-8"
        >
          <h2 className="font-semibold">Start from</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {SANDBOX_SCENARIOS.map((scenario) => (
              <button
                key={scenario.name}
                type="button"
                aria-pressed={scenario.name === scenarioName}
                className={`button ${scenario.name === scenarioName ? "button-primary" : ""}`}
                onClick={() => {
                  dispatch({ type: "load", scenario });
                  setScenarioName(scenario.name);
                  setAttempt((current) => current + 1);
                  fillPrompt("");
                }}
              >
                {scenario.name}
              </button>
            ))}
          </div>
          {repository.remote?.branches.main && (
            <button
              type="button"
              className="button mt-3"
              onClick={() => dispatch({ type: "teammate-push" })}
            >
              Have a teammate push to GitHub
            </button>
          )}

          <div className="mt-7 grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {COMMAND_REFERENCE.map(({ heading, commands }) => (
              <div key={heading}>
                <h2 className="font-semibold">{heading}</h2>
                <ul className="mt-1 divide-y divide-line">
                  {commands.map(([command, meaning]) => (
                    <li key={command}>
                      <button
                        type="button"
                        disabled={repository.editor !== null}
                        onClick={() => fillPrompt(command)}
                        className="group w-full py-2 text-left disabled:opacity-55"
                      >
                        <span className="block font-mono text-sm text-gold underline-offset-4 group-enabled:group-hover:underline">
                          {command}
                        </span>
                        <span className="block text-sm text-ink-muted">{meaning}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
