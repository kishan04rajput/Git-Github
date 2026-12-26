import { succeed, toOutput, type Command } from "./command-helpers";
import {
  commitChanges,
  initialize,
  listFiles,
  printFile,
  restoreFiles,
  showDiff,
  showStatus,
  stageFiles,
  writeFile,
} from "./file-commands";
import {
  checkOut,
  cherryPick,
  manageBranches,
  manageTags,
  merge,
  rebase,
  reset,
  revert,
  showLog,
  showReflog,
  switchBranch,
} from "./history-commands";
import { fetch, manageRemotes, pull, push, runGitHub } from "./remote-commands";
import { manageStashes } from "./stash-commands";
import { CommandError, type CommandResult, type Repository } from "./types";

const GIT_COMMANDS = new Map<string, Command>([
  ["init", initialize],
  ["status", showStatus],
  ["diff", showDiff],
  ["add", stageFiles],
  ["restore", restoreFiles],
  ["commit", commitChanges],
  ["stash", manageStashes],
  ["log", showLog],
  ["reflog", showReflog],
  ["branch", manageBranches],
  ["switch", switchBranch],
  ["checkout", checkOut],
  ["tag", manageTags],
  ["merge", merge],
  ["rebase", rebase],
  ["cherry-pick", cherryPick],
  ["revert", revert],
  ["reset", reset],
  ["remote", manageRemotes],
  ["push", push],
  ["fetch", fetch],
  ["pull", pull],
]);

/** Whether `git <name>` works in this site's terminal. */
export function isSimulatedCommand(name: string): boolean {
  return GIT_COMMANDS.has(name);
}

const HELP_TEXT = [
  `git ${[...GIT_COMMANDS.keys()].join(", ")}`,
  "gh pr create, gh pr list, gh pr merge",
  'echo "text" > file, echo "text" >> file, cat file, ls, clear',
].join("\n");

/** Runs one line of terminal input. The given repository is never modified. */
export function runCommand(repository: Repository, input: string): CommandResult {
  try {
    return dispatch(repository, input.trim());
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    return {
      repository,
      succeeded: false,
      output: [
        ...toOutput(error.message, "error"),
        ...(error.hint ? toOutput(error.hint, "hint") : []),
      ],
    };
  }
}

function dispatch(repository: Repository, input: string): CommandResult {
  const [program, ...programArguments] = splitWords(input);
  // Names like "constructor" collide with built-in object members.
  const reservedName = programArguments.find((word) => word in Object.prototype);
  if (reservedName) throw new CommandError(`'${reservedName}' can't be used as a name here.`);

  switch (program) {
    case undefined:
      return succeed(repository);
    case "help":
      return succeed(repository, HELP_TEXT);
    case "ls":
      return listFiles(repository, programArguments);
    case "cat":
      return printFile(repository, programArguments);
    case "touch":
    case "echo":
      return writeFromShell(repository, program, programArguments);
    case "gh":
      return runGitHub(requireInitialized(repository), programArguments);
    case "git":
      return runGit(repository, programArguments);
    default:
      throw new CommandError(
        `command not found: ${program}`,
        GIT_COMMANDS.has(program) ? `Did you mean git ${input}?` : "Type help to see what works here.",
      );
  }
}

function runGit(repository: Repository, [name, ...commandArguments]: string[]): CommandResult {
  if (!name || name === "help" || name === "--help") return succeed(repository, HELP_TEXT);
  const command = GIT_COMMANDS.get(name);
  if (!command) {
    throw new CommandError(
      `git: '${name}' isn't simulated here`,
      "Type help to see every command that works on this site.",
    );
  }
  return command(name === "init" ? repository : requireInitialized(repository), commandArguments);
}

function requireInitialized(repository: Repository): Repository {
  if (!repository.isInitialized) {
    throw new CommandError(
      "fatal: not a git repository (or any of the parent directories): .git",
      "Start one with git init.",
    );
  }
  return repository;
}

function writeFromShell(
  repository: Repository,
  program: "echo" | "touch",
  words: string[],
): CommandResult {
  if (program === "touch") {
    if (words.length === 0) throw new CommandError("usage: touch <file>");
    return succeed(
      words.reduce(
        (current, path) => writeFile(current, path, current.workingTree[path] ?? ""),
        repository,
      ),
    );
  }

  const isRedirect = (word: string) => word === ">" || word === ">>";
  const redirectPosition = words.findIndex(isRedirect);
  if (redirectPosition === -1) return succeed(repository, words.join(" "));
  const redirect = words[redirectPosition];
  const path = words[redirectPosition + 1];
  if (!path || isRedirect(path)) {
    throw new CommandError(`parse error: name a file after ${redirect}`);
  }
  const text = words.slice(0, redirectPosition).join(" ");
  const existingText = redirect === ">>" ? repository.workingTree[path] : undefined;
  return succeed(writeFile(repository, path, existingText ? `${existingText}\n${text}` : text));
}

/** Splits on spaces, keeps quoted text together, and isolates an unquoted `>` or `>>`. */
export function splitWords(input: string): string[] {
  const words: string[] = [];
  let word = "";
  let hasWord = false;
  let openQuote: string | null = null;
  let previousCharacter = "";

  const finishWord = () => {
    if (hasWord) words.push(word);
    word = "";
    hasWord = false;
  };

  // Phones like to insert curly quotes.
  for (const character of input.replace(/[“”]/g, '"').replace(/[‘’]/g, "'")) {
    if (openQuote) {
      if (character === openQuote) openQuote = null;
      else word += character;
    } else if (character === '"' || character === "'") {
      openQuote = character;
      hasWord = true;
    } else if (/\s/.test(character)) {
      finishWord();
    } else if (character === ">") {
      finishWord();
      if (previousCharacter === ">" && words.at(-1) === ">") words.pop();
      words.push(previousCharacter === ">" ? ">>" : ">");
    } else {
      word += character;
      hasWord = true;
    }
    previousCharacter = character;
  }
  if (openQuote) throw new CommandError(`Missing closing quote: ${openQuote}`);
  finishWord();
  return words;
}
