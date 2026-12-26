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
  createSession,
  describeLocation,
  submitCommand,
  type TerminalSession,
} from "@/session/terminal-session";
import { useCommandPreview } from "@/session/use-command-preview";
import { focusOnDesktop, useTypist } from "@/session/use-typist";
import { Stage } from "./stage";
import { Terminal } from "./terminal";

type SandboxAction =
  | { type: "submit"; input: string }
  | { type: "load"; scenario: SandboxScenario }
  | { type: "teammate-push" };

const createScenarioSession = (scenario: SandboxScenario) =>
  createSession(createScenarioRepository(scenario));

function updateSandbox(session: TerminalSession, action: SandboxAction): TerminalSession {
  switch (action.type) {
    case "submit":
      return submitCommand(session, action.input);
    case "load":
      return createScenarioSession(action.scenario);
    case "teammate-push": {
      const { repository } = session;
      const commitNumber = repository.sequence + 1;
      return {
        ...session,
        repository: pushAsTeammate(repository, "main", `Teammate's change ${commitNumber}`, {
          path: `teammate-${commitNumber}.txt`,
          content: "Written by someone else.",
        }),
      };
    }
  }
}

export function Sandbox() {
  const [session, dispatch] = useReducer(
    updateSandbox,
    SANDBOX_SCENARIOS[0],
    createScenarioSession,
  );
  const [scenarioName, setScenarioName] = useState(SANDBOX_SCENARIOS[0].name);
  /** A new key replays the opening of the timeline after loading a scenario. */
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const submit = useCallback((input: string) => dispatch({ type: "submit", input }), []);
  const { input, changeInput, insertWord } = useTypist(submit);
  const { repository } = session;
  const preview = useCommandPreview(repository, input);

  const fillPrompt = (command: string) => {
    changeInput(command);
    focusOnDesktop(inputRef.current);
  };

  return (
    <main className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)] lg:grid-rows-[minmax(280px,1.3fr)_minmax(290px,1fr)]">
      <h1 className="sr-only">Sandbox</h1>
      <Stage
        key={attempt}
        repository={repository}
        previewedRepository={preview?.repository}
        onSelectCommit={(commitId) => {
          insertWord(commitId);
          focusOnDesktop(inputRef.current);
        }}
        className={`sticky top-0 z-20 border-y border-line bg-field lg:static lg:h-auto ${repository.remote ? "h-[58dvh]" : "h-[42dvh]"}`}
      />
      <div className="lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <Terminal
          entries={session.entries}
          location={describeLocation(repository)}
          input={input}
          inputRef={inputRef}
          onInputChange={changeInput}
          onSubmit={(submittedInput) => {
            if (submittedInput.trim() !== "") submit(submittedInput);
            changeInput("");
          }}
          preview={preview}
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
                        onClick={() => fillPrompt(command)}
                        className="group w-full py-2 text-left"
                      >
                        <span className="block font-mono text-sm text-gold underline-offset-4 group-hover:underline">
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
