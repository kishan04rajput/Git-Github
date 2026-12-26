"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { OutputLine } from "@/git/types";
import type { CommandPreview } from "@/session/command-preview";
import type { TerminalEntry } from "@/session/terminal-session";
import { RichText } from "./rich-text";

interface TerminalProps {
  entries: TerminalEntry[];
  location: string;
  input: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onInputChange: (input: string) => void;
  onSubmit: (input: string) => void;
  /** Shown while nothing has been typed yet. */
  greeting: string;
  /** What the typed command would do. */
  preview?: CommandPreview | null;
  /** Something to know before typing. */
  notice?: string;
  className?: string;
}

const TONE_CLASSES: Record<OutputLine["tone"], string> = {
  plain: "text-ink-muted",
  success: "text-relief",
  error: "text-alarm",
  hint: "font-sans text-ink",
};

export function Terminal({
  entries,
  location,
  input,
  inputRef,
  onInputChange,
  onSubmit,
  greeting,
  preview,
  notice,
  className = "",
}: TerminalProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  /** How many commands back the arrow keys have gone. 0 is the line being typed. */
  const [historyOffset, setHistoryOffset] = useState(0);

  useEffect(() => {
    const scrollArea = scrollRef.current!;
    scrollArea.scrollTop = scrollArea.scrollHeight;
  }, [entries, preview]);

  const recallCommand = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const nextOffset = Math.min(
      Math.max(historyOffset + (event.key === "ArrowUp" ? 1 : -1), 0),
      entries.length,
    );
    setHistoryOffset(nextOffset);
    onInputChange(nextOffset === 0 ? "" : entries[entries.length - nextOffset].command);
  };

  return (
    <div
      ref={scrollRef}
      className={`relative overflow-y-auto bg-field-deep px-5 py-4 font-mono text-[0.9375rem] leading-relaxed ${className}`}
      onClick={() => {
        // Clicking anywhere focuses the prompt, unless text is being selected.
        if (window.getSelection()?.isCollapsed) inputRef.current?.focus();
      }}
    >
      {entries.length === 0 && <p className="mb-2 font-sans text-ink-muted">{greeting}</p>}
      <div role="log" aria-label="Terminal output">
        {entries.map((entry) => (
          <div key={entry.id} className="mb-3">
            <p className="break-words">
              <Prompt location={entry.branch} /> {entry.command}
            </p>
            {entry.output.map((line, position) => (
              <p
                key={position}
                className={`min-h-[1lh] whitespace-pre-wrap break-words ${TONE_CLASSES[line.tone]}`}
              >
                {line.text}
              </p>
            ))}
          </div>
        ))}
      </div>
      {notice && (
        <p id="terminal-notice" className="mb-2 max-w-[70ch] font-sans text-gold">
          {notice}
        </p>
      )}
      <form
        className="flex items-baseline gap-[1ch]"
        onSubmit={(event) => {
          event.preventDefault();
          setHistoryOffset(0);
          onSubmit(input);
        }}
      >
        <label htmlFor="terminal-input" className="shrink-0">
          <Prompt location={location} />
          <span className="sr-only">Type a command</span>
        </label>
        {/* 16px keeps iOS from zooming in on focus. */}
        <input
          id="terminal-input"
          ref={inputRef}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={recallCommand}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          aria-describedby={
            [notice && "terminal-notice", preview && "command-preview"].filter(Boolean).join(" ") ||
            undefined
          }
          className="min-w-0 flex-1 bg-transparent py-1 text-base caret-gold outline-none"
        />
      </form>
      {preview && <PreviewNote preview={preview} />}
    </div>
  );
}

function PreviewNote({ preview: { summary, resetOptions } }: { preview: CommandPreview }) {
  return (
    <div id="command-preview" className="mt-1 max-w-[70ch] font-sans text-ink-muted">
      <p>
        <span className="font-semibold text-ink">If you press Enter:</span>{" "}
        <RichText text={summary || "Your files and history stay as they are."} />
      </p>
      {resetOptions.length > 0 && (
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-t border-line pt-2">
          {resetOptions.map(({ mode, isChosen, effect }) => (
            <div key={mode} className={`contents ${isChosen ? "text-ink" : ""}`}>
              <dt className={`font-mono ${isChosen ? "text-gold" : ""}`}>
                {mode}
                {isChosen && <span className="sr-only"> (this command)</span>}
              </dt>
              <dd>
                <RichText text={effect} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function Prompt({ location }: { location: string }) {
  return (
    <span className="text-gold">
      {location && <span className="text-ink-muted">{location} </span>}$
    </span>
  );
}
