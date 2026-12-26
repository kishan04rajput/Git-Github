import type { ReactNode, RefObject } from "react";
import type { OpenEditor } from "@/git/types";

interface TextEditorProps {
  editor: OpenEditor;
  text: string;
  textRef: RefObject<HTMLTextAreaElement | null>;
  onTextChange: (text: string) => void;
  onSave: (text: string) => void;
  /** What saving would do. */
  children: ReactNode;
}

/** Stands in for the editor that Git opens when it needs more than one line from you. */
export function TextEditor({
  editor,
  text,
  textRef,
  onTextChange,
  onSave,
  children,
}: TextEditorProps) {
  return (
    <form
      className="overflow-hidden rounded-md border border-line bg-field focus-within:border-gold"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text);
      }}
    >
      <label htmlFor="git-editor" className="block border-b border-line px-3 py-1 text-sm text-gold">
        <span className="sr-only">Editing </span>
        {editor.file}
      </label>
      {/* 16px keeps iOS from zooming in on focus. */}
      <textarea
        id="git-editor"
        ref={textRef}
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
        rows={editor.file === "git-rebase-todo" ? 10 : 8}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="block w-full resize-y bg-transparent px-3 py-2 text-base leading-normal caret-gold outline-none lg:text-sm lg:leading-normal"
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-3 py-2">
        <button type="submit" className="button button-primary font-sans">
          Save and close
        </button>
        {/* Two lines are always kept free, so the text above doesn't jump while you type. */}
        <div className="min-w-64 flex-1 lg:min-h-14">{children}</div>
      </div>
    </form>
  );
}
