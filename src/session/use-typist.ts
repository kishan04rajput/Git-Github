"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CHARACTER_DELAY = 26;
const SUBMIT_DELAY = 260;
const COMMAND_DELAY = 750;

/** Controls a command line that can also type and submit commands by itself. */
export function useTypist(submit: (input: string) => void) {
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTyping = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setIsTyping(false);
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const typeCommands = useCallback(
    (commands: string[]) => {
      stopTyping();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        commands.forEach(submit);
        setInput("");
        return;
      }

      const wait = (delay: number, next: () => void) => {
        timerRef.current = setTimeout(next, delay);
      };
      const typeCommand = (commandPosition: number) => {
        const command = commands[commandPosition];
        const typeCharacter = (length: number) => {
          setInput(command.slice(0, length));
          if (length < command.length) {
            wait(CHARACTER_DELAY, () => typeCharacter(length + 1));
            return;
          }
          wait(SUBMIT_DELAY, () => {
            submit(command);
            setInput("");
            if (commandPosition === commands.length - 1) stopTyping();
            else wait(COMMAND_DELAY, () => typeCommand(commandPosition + 1));
          });
        };
        typeCharacter(1);
      };
      setIsTyping(true);
      typeCommand(0);
    },
    [stopTyping, submit],
  );

  /** The person takes over, so the typist lets go. */
  const changeInput = useCallback(
    (nextInput: string) => {
      stopTyping();
      setInput(nextInput);
    },
    [stopTyping],
  );

  const insertWord = useCallback(
    (word: string) => {
      stopTyping();
      setInput((current) => `${current.trimEnd()}${current.trim() ? " " : ""}${word}`);
    },
    [stopTyping],
  );

  return { input, isTyping, changeInput, insertWord, typeCommands, stopTyping };
}

/** Focuses the prompt on computers. On phones that would pop up the keyboard. */
export function focusOnDesktop(element: HTMLElement | null): void {
  if (window.matchMedia("(pointer: fine)").matches) element?.focus({ preventScroll: true });
}
